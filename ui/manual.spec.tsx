import { test, expect } from "@playwright/experimental-ct-react";
import type { Locator, Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { Cashier } from "../src/components/cashier";
import { RegisterManager } from "../src/components/register";
import { StaffManager } from "../src/components/staff";
import { MenuManager } from "../src/components/menu-manager";
import { SalesManager } from "../src/components/sales-manager";
import { Kitchen } from "../src/components/kitchen";
import { Kiosk } from "../src/components/kiosk";
import { AuditLog } from "../src/components/audit-log";
import { PickupMonitor } from "../src/components/monitor";
import { DeviceSettingsManager } from "../src/components/devices";
import Home from "../src/app/page";
import type { Fixtures } from "./mocks/fixtures";
import { summarizeCancellations, summarizeSales } from "../src/lib/sales/domain";
import { businessDate } from "../src/lib/orders/domain";
import { calls, clerk, closedState, manager, openState, orders, products, session, staff } from "./data";

/**
 * 操作マニュアルに添える画面の画像を撮る（public/manual/<名前>.jpg）。名前は src/lib/manual.ts の MANUAL_IMAGES と合わせる。
 * 普段のテストでは画像を上書きしないよう、MANUAL_IMAGES=1 のときだけ iPad の幅で撮る（npm run manual:images）。
 * 押す場所は赤い枠で囲む。
 */
// 上部バーのプリンタの表示が「接続中」になるよう、つながっているプリンタを入れる。
const printers = [{ id: "default", lastSeenAt: Date.now(), waiting: 0 }];
test.skip(() => !process.env.MANUAL_IMAGES, "MANUAL_IMAGES=1 のときだけ撮る");
test.beforeEach(() => { test.skip(test.info().project.name !== "ipad", "iPad の幅だけで撮る"); });

async function shoot(page: Page, name: string, highlight: Locator[] = []) {
  for (const target of highlight) await target.evaluate(el => { (el as HTMLElement).style.outline = "4px solid #d93025"; (el as HTMLElement).style.outlineOffset = "3px"; });
  // 表示のアニメーションが終わってから撮る。
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `public/manual/${name}.jpg`, type: "jpeg", quality: 80 });
}

test("overview-home", async ({ mount, page }) => {
  await mount(<Home/>, { hooksConfig: { role: "cashier", printers } satisfies Fixtures });
  await shoot(page, "overview-home");
});
test("cashier-pay", async ({ mount, page }) => {
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", printers, orders, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  await page.getByRole("button", { name: /A-02/ }).first().click();
  await shoot(page, "cashier-pay", [page.getByRole("button", { name: "現金でお会計" }), page.getByRole("button", { name: /Square決済を準備/ })]);
});
test("cashier-receipt", async ({ mount, page }) => {
  const paid = orders.find(o => o.paymentStatus === "paid")!;
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", printers, orders, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  await page.getByRole("button", { name: new RegExp(paid.callNumber) }).first().click();
  await page.getByRole("button", { name: /領収書/ }).click();
  await shoot(page, "cashier-receipt", [page.getByRole("dialog").getByRole("button", { name: /印刷/ })]);
});
test("register-open", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", printers, staff, currentStaff: manager, registerState: closedState, history: [] } satisfies Fixtures });
  await shoot(page, "register-open", [page.locator(".denom-grid"), page.getByRole("button", { name: /レジ開けする/ })]);
});
test("register-check", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", printers, staff, currentStaff: manager, registerState: openState, session, events: [], orders: [] } satisfies Fixtures });
  await shoot(page, "register-check", [page.locator(".denom-grid"), page.getByRole("button", { name: "点検を記録" })]);
});
test("register-close", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", printers, staff, currentStaff: manager, registerState: openState, session, events: [], orders: [] } satisfies Fixtures });
  await page.getByRole("tab", { name: "精算", exact: true }).click();
  await shoot(page, "register-close", [page.getByRole("textbox", { name: "繰越準備金" }), page.getByRole("button", { name: "精算する" })]);
});
test("menu-edit", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="メニュー管理" subtitle="商品・価格・販売状態" manual="menu"><MenuManager/></Shell>, { hooksConfig: { path: "/menu", printers, products, staff, currentStaff: manager } satisfies Fixtures });
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  await shoot(page, "menu-edit");
});
test("sales-report", async ({ mount, page }) => {
  const today = businessDate(new Date());
  const day = Date.parse(`${today}T00:00:00+09:00`);
  const shifted = orders.map(o => ({ ...o, paidAt: o.paidAt === null ? null : day + 43_200_000 - (o.paidAt % 3_600_000) }));
  const report = { ...summarizeSales(shifted, day, day + 86_400_000), cancellations: summarizeCancellations([], day, day + 86_400_000), from: today, to: today, generatedAt: day + 43_200_000 };
  await mount(<Shell tabbed title="売上管理" subtitle="日別・商品別の売上" manual="sales"><SalesManager/></Shell>, { hooksConfig: { path: "/sales", printers, staff, currentStaff: manager, responses: { "/api/sales": report } } satisfies Fixtures });
  await page.getByRole("button", { name: "売上を集計・更新" }).click();
  await expect(page.getByRole("heading", { name: "担当者別売上" })).toBeVisible();
  await shoot(page, "sales-report");
});
test("staff-list", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="担当者管理" subtitle="担当者の登録・無効化" manual="staff"><StaffManager/></Shell>, { hooksConfig: { path: "/staff", printers, staff, currentStaff: manager } satisfies Fixtures });
  await shoot(page, "staff-list");
});
test("audit-list", async ({ mount, page }) => {
  const at = Date.parse("2026-10-19T12:00:00+09:00");
  const entries = [
    { id: "a1", at, action: "payment.cash", uid: "u1", staffName: "佐藤", target: { type: "order", id: "o1", label: "A-01" }, details: { amount: 800 } },
    { id: "a2", at: at - 60_000, action: "order.refund", uid: "u1", staffName: "相澤", target: { type: "order", id: "o3", label: "A-03" }, details: { amount: 1300, reason: "注文間違い" } },
    { id: "a3", at: at - 180_000, action: "register.close", uid: "u1", staffName: "相澤", target: { type: "register", id: "r1" }, details: { counted: 104500, expected: 104600, difference: -100 } },
    { id: "a4", at: at - 240_000, action: "settings.devices", uid: "u1", staffName: "相澤", target: { type: "settings", id: "devices" }, details: { printer: "オン → オフ" } },
  ];
  await mount(<Shell tabbed fill title="操作ログ" subtitle="重要な操作の記録" manual="audit"><AuditLog/></Shell>, { hooksConfig: { path: "/audit", printers, staff, currentStaff: manager, responses: { "/api/audit": { entries } } } satisfies Fixtures });
  await page.getByRole("button", { name: "ログを表示" }).click();
  await shoot(page, "audit-list");
});
test("devices-status", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="機器設定" subtitle="レシートプリンタ・QRリーダー" manual="devices"><DeviceSettingsManager/></Shell>, { hooksConfig: { path: "/devices", staff, currentStaff: manager, printers } satisfies Fixtures });
  await shoot(page, "devices-status", [page.locator(".device-status"), page.getByRole("button", { name: "テスト印刷" })]);
});
test("kiosk-order", async ({ mount, page }) => {
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState, waitMinutes: 12 } satisfies Fixtures });
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  await shoot(page, "kiosk-order", [page.getByRole("button", { name: /注文内容を確認する/ })]);
});
test("kitchen-tickets", async ({ mount, page }) => {
  await mount(<Shell title="調理管理" subtitle="注文順に表示" fill manual="kitchen"><Kitchen/></Shell>, { hooksConfig: { role: "kitchen", orders, registerState: openState } satisfies Fixtures });
  await shoot(page, "kitchen-tickets", [page.getByRole("button", { name: "調理完了" }).first()]);
});
test("monitor-calls", async ({ mount, page }) => {
  await mount(<Shell manual="monitor" title="お受け取り番号" subtitle="受付へお越しください" monitor fill><PickupMonitor/></Shell>, { hooksConfig: { role: "monitor", calls } satisfies Fixtures });
  await shoot(page, "monitor-calls", [page.getByRole("button", { name: /音声案内/ })]);
});
