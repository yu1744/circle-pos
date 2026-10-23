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
import { ReceiptIssuer } from "../src/components/receipts";
import { CouponManager } from "../src/components/coupons";
import { PermissionsManager } from "../src/components/permissions";
import { StoreManager } from "../src/components/store-manager";
import { CustomerDisplay } from "../src/components/customer-display";
import { WaitStatusView } from "../src/components/wait-status";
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
  await mount(<Home/>, { hooksConfig: { role: "cashier", printers, store: { name: "そらカフェ" } } satisfies Fixtures });
  await shoot(page, "overview-home", [page.locator(".terminal-card").first()]);
});
const printerOk = { printers: [{ id: "default", lastSeenAt: Date.now() + 3_600_000, waiting: 0 }], devices: { printer: true } };
test("receipts-order", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="領収書" subtitle="領収書の発行・再発行" manual="receipts"><ReceiptIssuer/></Shell>, { hooksConfig: { path: "/receipts", staff, currentStaff: clerk, ...printerOk, responses: { "/api/orders/history": { orders, truncated: false } } } satisfies Fixtures });
  const paid = orders.find(o => o.paymentStatus === "paid")!;
  await page.getByRole("button", { name: new RegExp(paid.callNumber) }).first().click();
  await shoot(page, "receipts-order");
});
test("coupons-issue", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="クーポン" subtitle="クーポンの発行・使用状況" manual="coupons"><CouponManager/></Shell>, { hooksConfig: { path: "/coupons", staff, currentStaff: manager, ...printerOk, responses: { "/api/coupons": { coupons: [] } } } satisfies Fixtures });
  await page.getByLabel("割引額（円）").fill("100");
  await shoot(page, "coupons-issue", [page.getByRole("button", { name: /発行して印刷/ })]);
});
test("coupons-campaign", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="クーポン" subtitle="クーポンの発行・使用状況" manual="coupons"><CouponManager/></Shell>, { hooksConfig: { path: "/coupons", products, staff, currentStaff: manager, ...printerOk, responses: { "/api/coupons": { coupons: [] } } } satisfies Fixtures });
  await page.getByRole("radio", { name: "購入時の発券" }).click();
  await shoot(page, "coupons-campaign");
});
test("permissions-edit", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="権限" subtitle="責任者だけの操作の切り替え" manual="permissions"><PermissionsManager/></Shell>, { hooksConfig: { path: "/permissions", staff, currentStaff: manager } satisfies Fixtures });
  await shoot(page, "permissions-edit", [page.getByRole("radiogroup").first()]);
});
test("store-info", async ({ mount, page }) => {
  const store = { name: "そらカフェ", seller: "〇〇高校 3年A組", address: ["〒000-0000 東京都架空区見本町1-2-3"], url: "", tel: "03-0000-0000", registrationNumber: "" };
  await mount(<Shell tabbed fill title="店舗情報" subtitle="レシートに印字する店舗の情報とロゴ" manual="store"><StoreManager/></Shell>, { hooksConfig: { path: "/store", staff, currentStaff: manager, store, ...printerOk } satisfies Fixtures });
  await shoot(page, "store-info", [page.locator(".receipt-preview")]);
});
test("staff-badge", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="担当者管理" subtitle="担当者の登録・無効化" manual="staff"><StaffManager/></Shell>, { hooksConfig: { path: "/staff", staff, currentStaff: manager, store: { name: "そらカフェ" }, ...printerOk } satisfies Fixtures });
  await page.locator(".management-form").getByLabel("名前").fill("山田 花子");
  await page.getByRole("figure", { name: "担当者カードの見本" }).scrollIntoViewIfNeeded();
  await shoot(page, "staff-badge", [page.getByRole("figure", { name: "担当者カードの見本" })]);
});
test("customer-display", async ({ mount, page }) => {
  const items = [{ name: "焼きそば", quantity: 2, amount: 800 }, { name: "ラムネ", quantity: 1, amount: 150 }];
  await mount(<Shell manual="customerDisplay" title="お会計" subtitle="お客様表示" monitor fill><CustomerDisplay/></Shell>, { hooksConfig: { role: "cashier", customerDisplay: { phase: "order", callNumber: "A-12", items, subtotal: 950, discount: 0, total: 950, received: 1000, change: 50, updatedAt: Date.now() } } satisfies Fixtures });
  await shoot(page, "customer-display");
});
test("cashier-pay", async ({ mount, page }) => {
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", printers, orders, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  await page.getByRole("button", { name: /A-02/ }).first().click();
  await shoot(page, "cashier-pay", [page.getByRole("button", { name: "現金でお会計" }), page.getByRole("button", { name: /Squareで決済/ })]);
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
  await shoot(page, "monitor-calls", [page.getByRole("status", { name: /通知音：/ })]);
});

test("customer-samples-kiosk", async ({ mount, page }) => {
  await page.clock.install();
  const menu = products.map((product, index) => index ? product : { ...product, options: [{ id: "large", name: "大盛り", price: 100 }, { id: "plain", name: "青のりなし", price: 0 }] });
  await mount(<Shell title="セルフ注文" subtitle="" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products: menu, registerState: openState, waitMinutes: 12, store: { name: "そらカフェ" }, responses: { "/api/orders": { id: "sample", callNumber: "A-12", printing: false } } } satisfies Fixtures });
  await page.clock.fastForward(61_000); await page.clock.resume();
  await expect(page.locator(".kiosk-attract")).toBeVisible();
  await shoot(page, "kiosk-welcome");
  await page.getByRole("button", { name: "タッチして注文をはじめる" }).click();
  await page.locator(".product-card:not(:disabled)").first().click();
  await shoot(page, "kiosk-options");
  await page.getByRole("button", { name: "この内容で追加" }).click();
  await shoot(page, "kiosk-order");
  await page.getByRole("button", { name: "注文内容を確認する" }).click();
  await shoot(page, "kiosk-confirm");
  await page.getByRole("button", { name: "注文を確定する" }).click();
  await expect(page.getByText("ご注文を受け付けました", { exact: true })).toBeVisible();
  await shoot(page, "kiosk-done");
});
test("customer-samples-kiosk-closed", async ({ mount, page }) => {
  await mount(<Shell title="セルフ注文" subtitle="" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: closedState } satisfies Fixtures });
  await shoot(page, "kiosk-closed");
});
test("customer-samples-kiosk-error", async ({ mount, page }) => {
  await mount(<Shell title="セルフ注文" subtitle="" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState, responses: { "/api/orders": { id: "sample", callNumber: "A-12", printing: true, printProblem: "プリンタからの問い合わせがありません。電源・ネットワークを確認してください。" } } } satisfies Fixtures });
  await page.locator(".product-card:not(:disabled)").first().click();
  await page.getByRole("button", { name: "注文内容を確認する" }).click();
  await page.getByRole("button", { name: "注文を確定する" }).click();
  await expect(page.getByText("番号札を印刷できませんでした", { exact: true })).toBeVisible();
  await shoot(page, "kiosk-print-error");
});
test("customer-samples-display", async ({ mount, page }) => {
  await mount(<Shell title="お会計" subtitle="" monitor fill><CustomerDisplay/></Shell>, { hooksConfig: { role: "cashier", store: { name: "そらカフェ" }, customerDisplay: { phase: "idle", updatedAt: Date.now() } } satisfies Fixtures });
  await shoot(page, "customer-display-idle");
  const state = { phase: "order", callNumber: "A-12", items: [{ name: "焼きそば", quantity: 2, amount: 800 }, { name: "ラムネ", quantity: 1, amount: 150 }], subtotal: 950, total: 950, discount: 0, received: 1000, change: 50, updatedAt: Date.now() };
  await page.evaluate(state => (window as unknown as { __updateFixtures: (p: object) => void }).__updateFixtures({ customerDisplay: state }), state);
  await shoot(page, "customer-display");
  await page.evaluate(state => (window as unknown as { __updateFixtures: (p: object) => void }).__updateFixtures({ customerDisplay: { ...state, phase: "paid", updatedAt: Date.now() } }), state);
  await shoot(page, "customer-display-thanks");
});
test("customer-samples-monitor", async ({ mount, page }) => {
  await mount(<Shell title="呼出表示" subtitle="" monitor fill><PickupMonitor/></Shell>, { hooksConfig: { role: "monitor", calls } satisfies Fixtures });
  await shoot(page, "monitor-calls");
  await page.evaluate(() => (window as unknown as { __updateFixtures: (p: object) => void }).__updateFixtures({ calls: [] }));
  await shoot(page, "monitor-empty");
});
test("customer-samples-phone", async ({ mount, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let status = "queued";
  await page.route("**/api/wait/**", route => route.fulfill({ json: { status, callNumber: "A-12", ahead: 3, waitMinutes: 8 } }));
  await mount(<Shell title="待ち状況" subtitle="番号札の QR から" customerFacing><WaitStatusView ticket="sample-order"/></Shell>, { hooksConfig: { role: null } satisfies Fixtures });
  await expect(page.getByRole("dialog", { name: "アンケートにご協力ください" })).toBeVisible();
  await shoot(page, "customer-survey-invitation");
  await page.getByRole("button", { name: "アンケートに回答する" }).click();
  await shoot(page, "customer-survey");
  await page.keyboard.press("Escape");
  await shoot(page, "customer-wait");
  status = "ready";
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("heading", { name: "調理が完了しました" })).toBeVisible();
  await shoot(page, "customer-ready");
  status = "completed";
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("heading", { name: "お受け取り済みです" })).toBeVisible();
  await shoot(page, "customer-completed");
  status = "cancelled";
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("heading", { name: "この注文は取り消されました" })).toBeVisible();
  await shoot(page, "customer-cancelled");
});
