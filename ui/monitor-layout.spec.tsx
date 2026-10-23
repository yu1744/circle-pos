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
    for (const [tone, expected] of [["waiting", 200 / 132], ["ready", 240 / 170]] as const) {
      await expect.poll(async () => {
        const ratios = await page.locator(`.call-card.${tone}`).evaluateAll(cards => cards.map(card => { const r = card.getBoundingClientRect(); return r.width / r.height; }));
        return ratios.length > 0 && ratios.every(ratio => Math.abs(ratio - expected) < 0.05);
      }, { message: tone }).toBe(true);
    }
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


test("ページが自動で切り替わり、動きを減らす設定ではスライドしない", async ({ mount, page }) => {
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await mount(<Shell manual="monitor" title="お受け取り番号" subtitle="" monitor fill><PickupMonitor/></Shell>, { hooksConfig: { role: "monitor", calls: Array.from({ length: 40 }, (_, i) => call(i, true)) } satisfies Fixtures });
  const section = page.locator(".call-section.ready");
  await expect(section.locator(".monitor-paging")).toContainText("1 /");
  const grid = section.locator(".call-grid");
  await expect(grid).toHaveCSS("animation-name", "call-page-slide");
  await expect(grid).toHaveCSS("animation-duration", "0.8s");
  const first = await grid.elementHandle();
  await page.clock.runFor(8100);
  await expect(section.locator(".monitor-paging")).toContainText("2 /");
  expect(await first!.evaluate(el => el.isConnected)).toBe(false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(grid).toHaveCSS("animation-name", "none");
});
