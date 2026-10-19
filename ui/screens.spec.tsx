import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { Cashier } from "../src/components/cashier";
import { RegisterManager } from "../src/components/register";
import { StaffManager } from "../src/components/staff";
import { MenuManager } from "../src/components/menu-manager";
import { SalesManager } from "../src/components/sales-manager";
import { Kitchen } from "../src/components/kitchen";
import { Kiosk } from "../src/components/kiosk";
import Home from "../src/app/page";
import { AuditLog } from "../src/components/audit-log";
import { PickupMonitor } from "../src/components/monitor";
import type { Fixtures } from "./mocks/fixtures";
import { summarizeCancellations, summarizeSales } from "../src/lib/sales/domain";
import { businessDate } from "../src/lib/orders/domain";
import { calls, clerk, closedState, events, manager, openState, orders, products, session, staff } from "./data";

/**
 * 画面の配置ルールを確かめる。違反したら失敗し、どの画面でもスクリーンショットを test-results/screens に残す。
 * - 横にはみ出さない
 * - 運用画面は本文をスクロールさせない（ページ送りで見せる）
 * - テンキーは画面内に収まり、本文と重ならない
 */
async function check(page: Page, name: string, options: { noScroll?: boolean } = {}) {
  await page.waitForTimeout(150);
  await page.screenshot({ path: `test-results/screens/${test.info().project.name}/${name}.png` });
  const layout = await page.evaluate(() => {
    const body = document.querySelector(".page-body") as HTMLElement | null;
    const keypad = document.querySelector(".keypad")?.getBoundingClientRect();
    const main = document.querySelector(".keypad-layout-main")?.getBoundingClientRect();
    const overflowing = [...document.querySelectorAll<HTMLElement>(".page-body, .page-body *")].filter(el => {
      const style = getComputedStyle(el);
      return /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1;
    }).map(el => el.className || el.tagName);
    return {
      horizontal: document.documentElement.scrollWidth - window.innerWidth,
      bodyScroll: body ? body.scrollHeight - body.clientHeight : 0,
      overflowing,
      keypad: keypad ? { top: keypad.top, bottom: keypad.bottom, left: keypad.left, right: keypad.right } : null,
      mainRight: main?.right ?? null,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
  });
  expect(layout.horizontal, "横にはみ出していない").toBeLessThanOrEqual(0);
  if (options.noScroll) expect(layout.overflowing, "スクロールしている要素がない").toEqual([]);
  if (layout.keypad) {
    expect(layout.keypad.top, "テンキーが画面内").toBeGreaterThanOrEqual(0);
    expect(layout.keypad.bottom).toBeLessThanOrEqual(layout.viewport.height);
    if (layout.mainRight !== null) expect(layout.mainRight, "テンキーと本文が重ならない").toBeLessThanOrEqual(layout.keypad.left);
  }
}
const phone = () => test.info().project.name === "phone";

test("端末メニュー", async ({ mount, page }) => {
  await mount(<Home/>, { hooksConfig: { role: "cashier" } satisfies Fixtures });
  await check(page, "home", { noScroll: !phone() });
});
test("受付・会計（営業中）", async ({ mount, page }) => {
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  await check(page, "cashier", { noScroll: !phone() });
  await page.getByRole("button", { name: /A-02/ }).first().click();
  await check(page, "cashier-selected", { noScroll: !phone() });
  await page.getByRole("button", { name: "現金でお会計" }).click();
  await check(page, "cashier-cash-modal");
});
test("受付・会計（番号札プリンタ）", async ({ mount, page }) => {
  const now = Date.now();
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState, printers: [{ id: "default", lastSeenAt: now - 5_000, waiting: 2 }, { id: "kitchen", lastSeenAt: now - 300_000, lastError: "EPTR_REC_EMPTY", lastErrorAt: now - 60_000 }] } satisfies Fixtures });
  if (!phone()) await expect(page.getByText("接続中")).toBeVisible();
  await expect(page.getByText(/番号札プリンタ.*つながっていません/)).toBeVisible();
  await check(page, "cashier-printer", { noScroll: !phone() });
  await page.getByRole("button", { name: /A-02/ }).first().click();
  await expect(page.getByRole("button", { name: "番号札を再印刷" })).toBeVisible();
  await check(page, "cashier-reprint", { noScroll: !phone() });
});
test("担当者の切り替え", async ({ mount, page }) => {
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: null, registerState: openState } satisfies Fixtures });
  // 担当者が未設定なら、切り替えのダイアログが最初から開いていて閉じられない。
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("button", { name: "やめる" })).toHaveCount(0);
  await check(page, "staff-sign-in");
});
test("レジ点検・精算（準備中）", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: closedState, history: [{ ...session, status: "closed", closedAt: session.openedAt + 8 * 3_600_000, counted: 104500, expected: 104600, difference: -100, carryOver: 30000, deposit: 74500, closedStaffName: "相澤" }] } satisfies Fixtures });
  await check(page, "register-closed", { noScroll: !phone() });
  await page.getByRole("tab", { name: "精算履歴" }).click();
  await check(page, "register-history", { noScroll: !phone() });
  await page.locator(".register-rows .register-row").first().click();
  await check(page, "register-report");
});
test("レジ点検・精算（営業中）", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: openState, session, events, orders } satisfies Fixtures });
  await check(page, "register-open", { noScroll: !phone() });
  for (const [tab, name] of [["入出金", "register-movement"], ["精算", "register-close"], ["この営業の記録", "register-events"]] as const) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await check(page, name, { noScroll: !phone() });
  }
});
test("担当者管理", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="担当者管理" subtitle="担当者の登録・無効化" manual="staff"><StaffManager/></Shell>, { hooksConfig: { path: "/staff", staff, currentStaff: manager } satisfies Fixtures });
  await check(page, "staff", { noScroll: !phone() });
});
test("メニュー管理", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="メニュー管理" subtitle="商品・価格・販売状態" manual="menu"><MenuManager/></Shell>, { hooksConfig: { path: "/menu", products, staff, currentStaff: manager } satisfies Fixtures });
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  await check(page, "menu", { noScroll: !phone() });
});
test("売上管理", async ({ mount, page }) => {
  // 画面は今日の日付で開くので、集計結果も今日の日付で作る（日付を固定すると、日が変わったときに一致しない）。
  const today = businessDate(new Date());
  const day = Date.parse(`${today}T00:00:00+09:00`);
  const shifted = orders.map(o => ({ ...o, paidAt: o.paidAt === null ? null : day + 43_200_000 - (o.paidAt % 3_600_000) }));
  const report = { ...summarizeSales(shifted, day, day + 86_400_000), cancellations: summarizeCancellations([{ ...orders[1], fulfillmentStatus: "cancelled", cancelledAt: day + 3_600_000, cancelReason: "注文間違い", cancelStaffName: "佐藤" }], day, day + 86_400_000), from: today, to: today, generatedAt: day + 43_200_000 };
  await mount(<Shell tabbed title="売上管理" subtitle="日別・商品別の売上" manual="sales"><SalesManager/></Shell>, { hooksConfig: { path: "/sales", staff, currentStaff: manager, responses: { "/api/sales": report } } satisfies Fixtures });
  await check(page, "sales");
  await page.getByRole("button", { name: "売上を集計・更新" }).click();
  await expect(page.getByRole("heading", { name: "担当者別売上" })).toBeVisible();
  await check(page, "sales-report");
});
test("調理管理", async ({ mount, page }) => {
  await mount(<Shell title="調理管理" subtitle="注文順に表示" fill manual="kitchen"><Kitchen/></Shell>, { hooksConfig: { role: "kitchen", orders, registerState: openState } satisfies Fixtures });
  await check(page, "kitchen", { noScroll: !phone() });
});
test("セルフ注文（営業中）", async ({ mount, page }) => {
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState, waitMinutes: 12 } satisfies Fixtures });
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  await check(page, "kiosk", { noScroll: !phone() });
});
test("セルフ注文（準備中）", async ({ mount, page }) => {
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: closedState } satisfies Fixtures });
  await check(page, "kiosk-closed", { noScroll: true });
});

test("割引と領収書", async ({ mount, page }) => {
  const paid = orders.find(o => o.paymentStatus === "paid")!;
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders: orders.map(o => o.id === "o1" ? { ...o, subtotal: 800, discountAmount: 100, discountReason: "クーポン", totalAmount: 700 } : o), staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  const search = page.getByRole("textbox", { name: "呼出番号で検索" });
  await search.fill("01");
  await page.getByRole("button", { name: /A-01/ }).first().click();
  await page.getByRole("button", { name: "割引を変更" }).click();
  await check(page, "cashier-discount-modal");
  await page.getByRole("dialog").getByRole("button", { name: "戻る" }).click();
  // スマートフォン幅では注文を選ぶと一覧が隠れるので、一覧に戻ってから探す。
  if (phone()) await page.getByRole("button", { name: "一覧に戻る" }).click();
  await search.fill(paid.callNumber.replace(/\D/g, ""));
  await page.getByRole("button", { name: new RegExp(paid.callNumber) }).first().click();
  await page.getByRole("button", { name: /領収書/ }).click();
  await check(page, "cashier-receipt");
});

test("操作ログ", async ({ mount, page }) => {
  const at = Date.parse("2026-10-19T12:00:00+09:00");
  const entries = [
    { id: "a1", at, action: "payment.cash", uid: "u1", staffName: "佐藤", target: { type: "order", id: "o1", label: "A-01" }, details: { amount: 800 } },
    { id: "a2", at: at - 60_000, action: "order.refund", uid: "u1", staffName: "相澤", target: { type: "order", id: "o3", label: "A-03" }, details: { amount: 1300, reason: "注文間違い" } },
    { id: "a3", at: at - 120_000, action: "staff.sign-in-failed", uid: "u1", staffName: null, target: { type: "staff", id: "s2", label: "佐藤" }, details: { code: "0002", failures: 2 } },
    { id: "a4", at: at - 180_000, action: "register.close", uid: "u1", staffName: "相澤", target: { type: "register", id: "r1" }, details: { counted: 104500, expected: 104600, difference: -100, carryOver: 30000, deposit: 74500 } },
    { id: "a5", at: at - 240_000, action: "product.save", uid: "u1", staffName: "相澤", target: { type: "product", id: "p0", label: "焼きそば" }, details: { price: "400 → 450" } },
  ];
  await mount(<Shell tabbed fill title="操作ログ" subtitle="重要な操作の記録" manual="audit"><AuditLog/></Shell>, { hooksConfig: { path: "/audit", staff, currentStaff: manager, responses: { "/api/audit": { entries } } } satisfies Fixtures });
  await page.getByRole("button", { name: "ログを表示" }).click();
  await check(page, "audit", { noScroll: !phone() });
  await page.getByRole("radio", { name: "担当者" }).click();
  await expect(page.locator(".audit-list .audit-row", { hasText: "切り替えの失敗" })).toBeVisible();
  await page.getByRole("radio", { name: "すべて" }).click();
  await page.locator(".audit-list .audit-row", { hasText: "会計取消（現金返金）" }).click();
  await check(page, "audit-detail");
});
test("注文完了", async ({ mount, page }) => {
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState, waitMinutes: 12, responses: { "/api/orders": { callNumber: "A-25", printing: true } } } satisfies Fixtures });
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  await page.getByRole("button", { name: /注文内容を確認する/ }).click();
  await page.getByRole("button", { name: "注文を確定する" }).click();
  await expect(page.getByText("A-25")).toBeVisible();
  await expect(page.getByText("番号札をお取りください")).toBeVisible();
  await page.waitForTimeout(2000);
  await check(page, "kiosk-done", { noScroll: !phone() });
});

test("呼出表示", async ({ mount, page }) => {
  await mount(<Shell manual="monitor" title="お受け取り番号" subtitle="受付へお越しください" monitor fill><PickupMonitor/></Shell>, { hooksConfig: { role: "monitor", calls } satisfies Fixtures });
  await expect(page.getByRole("heading", { name: /お呼び出し中/ })).toBeVisible();
  await check(page, "monitor", { noScroll: true });
});
