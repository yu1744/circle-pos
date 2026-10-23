import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { PickupMonitor } from "../src/components/monitor";
import type { Fixtures } from "./mocks/fixtures";
import type { Call } from "../src/types/order";

/** 呼出表示：件数が変わってもカードの形（横:縦）は変えない（大きさだけ変える）。 */
const now = Date.parse("2026-10-23T12:00:00+09:00");
const call = (i: number, ready: boolean): Call => ({ id: `c${i}`, callNumber: `A-${String(i + 1).padStart(2, "0")}`, status: ready ? "ready" : "queued", queuedAt: now - 3_600_000 + i, readyAt: ready ? now - 60_000 + i : null });

for (const [label, waiting, ready] of [["少ない", 1, 1], ["5件と10件", 5, 10], ["多い（ページ送り）", 40, 40]] as const) {
  test(`カードの形は件数で変わらない（${label}）`, async ({ mount, page }) => {
    const calls = [...Array.from({ length: waiting }, (_, i) => call(i, false)), ...Array.from({ length: ready }, (_, i) => call(100 + i, true))];
    await mount(<Shell manual="monitor" title="お受け取り番号" subtitle="受付へお越しください" monitor fill><PickupMonitor/></Shell>, { hooksConfig: { role: "monitor", calls } satisfies Fixtures });
    // 枠を測ってからカードの大きさが決まるので、そろうまで待つ。
    for (const [tone, expected] of [["waiting", 240 / 170], ["ready", 240 / 170]] as const) {
      await expect.poll(async () => {
        const ratios = await page.locator(`.call-card.${tone}`).evaluateAll(cards => cards.map(card => { const r = card.getBoundingClientRect(); return r.width / r.height; }));
        return ratios.length > 0 && ratios.every(ratio => Math.abs(ratio - expected) < 0.05);
      }, { message: tone }).toBe(true);
    }
    const sizes = await page.locator(".call-section").evaluateAll(sections => sections.map(section => {
      const card = section.querySelector(".call-card")!;
      const rect = card.getBoundingClientRect();
      return { width: rect.width, height: rect.height, font: getComputedStyle(card.querySelector("strong")!).fontSize };
    }));
    expect(Math.abs(sizes[0].width - sizes[1].width)).toBeLessThanOrEqual(1);
    expect(Math.abs(sizes[0].height - sizes[1].height)).toBeLessThanOrEqual(1);
    expect(sizes[0].font).toBe(sizes[1].font);
    if (waiting === 40) {
      await expect(page.locator(".monitor-page-banner.has-pages")).toHaveCount(2);
      await expect(page.getByText("ほかのページにも", { exact: false })).toHaveCount(0);
      const singleRow = await page.locator(".monitor-paging").evaluateAll(labels => labels.every(el => {
        const number = el.querySelector("strong")!.getBoundingClientRect();
        const note = el.querySelector("small")!.getBoundingClientRect();
        return note.left >= number.right && note.top >= number.top && note.bottom <= number.bottom && Math.abs(note.right - el.getBoundingClientRect().right) < 1;
      }));
      expect(singleRow).toBe(true);
      const sizes = await page.locator(".monitor-paging strong").evaluateAll(labels => labels.map(el => parseFloat(getComputedStyle(el).fontSize)));
      expect(sizes.every(size => size >= 30)).toBe(true);
    }
    const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(horizontalOverflow).toBe(false);
    await expect(page.locator(".topbar, .clock, .monitor-description")).toHaveCount(0);
    await expect(page.locator(".monitor-controls").getByRole("button", { name: "従業員", exact: true })).toBeVisible();
    // 番号は1行で出す（3けたの番号でも折り返さない）。
    const lines = await page.locator(".call-card strong").evaluateAll(numbers => numbers.map(el => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))));
    expect(lines.every(count => count <= 1)).toBe(true);
    // カードは枠からはみ出さない。
    await expect.poll(() => page.locator(".call-area").evaluateAll(areas => areas.some(area => area.scrollHeight > area.clientHeight + 1 || area.scrollWidth > area.clientWidth + 1)), { message: "スライド完了後、カードが枠内に収まる" }).toBe(false);
    await page.screenshot({ path: test.info().outputPath(`monitor-layout-${waiting}.png`) });
  });
}


test("前後のページがつながって2.8秒でスクロールし、動きを減らす設定にも対応する", async ({ mount, page }) => {
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await mount(<Shell manual="monitor" title="お受け取り番号" subtitle="" monitor fill><PickupMonitor/></Shell>, { hooksConfig: { role: "monitor", calls: Array.from({ length: 40 }, (_, i) => call(i, true)) } satisfies Fixtures });
  const section = page.locator(".call-section.ready");
  await expect(section.locator(".monitor-paging")).toContainText("1 /");
  await expect(section.locator(".call-page-outgoing")).toHaveCount(0);
  const firstNumbers = await section.locator(".call-card strong").allTextContents();
  await page.clock.runFor(8100);
  await expect(section.locator(".monitor-paging")).toContainText("2 /");
  const incoming = section.locator(".call-page-incoming");
  const outgoing = section.locator(".call-page-outgoing");
  await expect(incoming).toHaveCSS("animation-duration", "2.8s");
  await expect(outgoing).toHaveAttribute("aria-hidden", "true");
  expect(await outgoing.locator("strong").allTextContents()).toEqual(firstNumbers);
  // 同じ時刻の前後ページが、カードの間隔12pxを保って連続している。
  await section.locator(".call-grid").evaluateAll(grids => grids.forEach(grid => grid.getAnimations().forEach(animation => { animation.pause(); animation.currentTime = 1400; })));
  const before = await outgoing.boundingBox();
  const after = await incoming.boundingBox();
  expect(Math.abs(after!.y - (before!.y + before!.height) - 12)).toBeLessThan(1);
  await page.screenshot({ path: test.info().outputPath("continuous-scroll.png") });
  // 時計だけを進めても、動きが終わる前に前ページを消さない。
  await page.clock.runFor(3000);
  await expect(outgoing).toHaveCount(1);
  await section.locator(".call-grid").evaluateAll(grids => grids.forEach(grid => grid.getAnimations().forEach(animation => animation.finish())));
  await expect(outgoing).toHaveCount(0);
  await expect(section.locator(".call-grid")).toHaveCount(1);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.runFor(5000);
  await expect(section.locator(".call-page-incoming")).toHaveCSS("animation-name", "none");
  await expect(section.locator(".call-page-outgoing")).toBeHidden();
});
