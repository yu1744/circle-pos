import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { PickupMonitor } from "../src/components/monitor";
import type { Fixtures } from "./mocks/fixtures";
import type { Call } from "../src/types/order";

/**
 * 呼出表示：新しい番号が出たら、カードの反転に加えて画面の外周を黄色で点滅させ、
 * 点滅している間はその番号のページから切り替えない（強調が終わったら、また自動で切り替える）。
 */
const now = Date.parse("2026-10-23T12:00:00+09:00");
const ready = (i: number): Call => ({ id: `r${i}`, callNumber: `A-${String(i + 1).padStart(2, "0")}`, status: "ready", queuedAt: now - 3_600_000, readyAt: now - (60 - i) * 60_000 });
const queued: Call = { id: "q1", callNumber: "A-61", status: "queued", queuedAt: now - 600_000, readyAt: null };
// お呼び出し中が何ページにもなるよう多めに並べる。
const many = [...Array.from({ length: 40 }, (_, i) => ready(i)), queued];
const update = (page: Page, calls: Call[]) => page.evaluate(value => (window as unknown as { __updateFixtures: (patch: { calls: Call[] }) => void }).__updateFixtures({ calls: value }), calls);
const paging = (page: Page) => page.locator(".call-section.ready .monitor-paging");

test("新しい番号が出たら外周を黄色で点滅させ、点滅が終わるまでそのページに留める", async ({ mount, page }) => {
  // 時計は止めて、テストの中で進める（スクリーンショットなどにかかる本物の時間で、強調の12秒を越えないように）。
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1);
  await mount(<Shell manual="monitor" title="お受け取り番号" subtitle="受付へお越しください" monitor fill><PickupMonitor/></Shell>, { hooksConfig: { role: "monitor", calls: many } satisfies Fixtures });
  await expect(paging(page)).toContainText("1 /");
  await expect(page.locator(".monitor-alert")).toHaveCount(0);
  // A-61 ができあがる（いちばん後ろ＝最後のページに並ぶ）。
  await update(page, many.map(c => c.id === "q1" ? { ...c, status: "ready", readyAt: now } : c));
  const card = page.locator(".call-card.ready.is-new", { hasText: "A-61" });
  await expect(card).toBeVisible();
  await expect(page.locator(".monitor-alert")).toBeVisible();
  await expect(paging(page)).toContainText("新しい番号を表示中");
  const shown = await paging(page).innerText();
  // ふだんは8秒で次のページへ移るが、強調している間（12秒）は留まる。
  await page.clock.runFor(11_000);
  await expect(card).toBeVisible();
  expect(await paging(page).innerText()).toBe(shown);
  // 強調が終わると外周の点滅は消え、また自動で切り替わる。
  await page.clock.runFor(1_500);
  await expect(page.locator(".monitor-alert")).toHaveCount(0);
  await expect(paging(page)).toContainText("自動で切り替わります");
  await page.clock.runFor(8_500);
  // 次のページへ連続スクロールし、完了してから前ページを片付ける。
  await expect(page.locator(".call-section.ready .call-page-outgoing")).toHaveCount(1);
  await page.locator(".call-section.ready .call-grid").evaluateAll(grids => grids.forEach(grid => grid.getAnimations().forEach(animation => animation.finish())));
  await expect(page.locator(".call-card", { hasText: "A-61" })).toHaveCount(0);
});

test("番号が続けて出たときは、外周の点滅を最初からやり直す", async ({ mount, page }) => {
  // 時計は止めて、テストの中で進める（スクリーンショットなどにかかる本物の時間で、強調の12秒を越えないように）。
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1);
  const few = [ready(0), { ...queued, id: "q1" }, { ...queued, id: "q2", callNumber: "A-62" }];
  await mount(<Shell manual="monitor" title="お受け取り番号" subtitle="受付へお越しください" monitor fill><PickupMonitor/></Shell>, { hooksConfig: { role: "monitor", calls: few } satisfies Fixtures });
  await update(page, few.map(c => c.id === "q1" ? { ...c, status: "ready", readyAt: now } : c));
  const first = await page.locator(".monitor-alert").elementHandle();
  await page.clock.runFor(5_000);
  await update(page, few.map(c => c.id.startsWith("q") ? { ...c, status: "ready", readyAt: now + 5_000 } : c));
  await expect(page.locator(".monitor-alert")).toHaveCount(1);
  expect(await first!.evaluate(element => element.isConnected)).toBe(false);
  // 2件目から12秒たつまでは点滅を続ける（1件目の強調が先に終わっても消さない）。
  await page.clock.runFor(8_000);
  await expect(page.locator(".monitor-alert")).toHaveCount(1);
  await page.clock.runFor(4_500);
  await expect(page.locator(".monitor-alert")).toHaveCount(0);
});
