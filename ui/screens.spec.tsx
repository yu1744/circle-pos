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
import { DeviceSettingsManager } from "../src/components/devices";
import { WaitStatusView } from "../src/components/wait-status";
import { CouponManager } from "../src/components/coupons";
import { PaymentTerminal } from "../src/components/payment-terminal";
import { CASHIER_GROUPS, TERMINAL_SCREENS, screensOf } from "../src/lib/screens";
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
/** scrollable は、中だけで縦にスクロールしてよい要素のクラス（入力欄の多いフォームなど）。 */
async function check(page: Page, name: string, options: { noScroll?: boolean; scrollable?: string[] } = {}) {
  await page.waitForTimeout(150);
  await page.evaluate(() => document.fonts.ready);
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
  if (options.noScroll) expect(layout.overflowing.filter(name => !options.scrollable?.includes(name)), "スクロールしている要素がない").toEqual([]);
  if (layout.keypad) {
    expect(layout.keypad.top, "テンキーが画面内").toBeGreaterThanOrEqual(0);
    expect(layout.keypad.bottom).toBeLessThanOrEqual(layout.viewport.height);
    if (layout.mainRight !== null) expect(layout.mainRight, "テンキーと本文が重ならない").toBeLessThanOrEqual(layout.keypad.left);
  }
}
/** 画面が出そろい、QR リーダーの読み取りを受け付けるようになるまで待つ（表示の直後に読むと、受け付ける前に文字が届くことがある）。 */
async function readyToScan(page: Page) {
  await expect(page.locator(".order-row, .scan-test").first()).toBeVisible();
  await page.waitForTimeout(100);
}
/**
 * QR リーダーと同じ速さで文字を送る（キーのイベントを間を空けずに出して、最後に Enter）。
 * テストを並べて動かすとキーボード入力の間隔が空き、人の入力と判定されることがあるため、読み取りそのものを確かめたいテストで使う。
 */
async function scan(page: Page, text: string) {
  await page.evaluate(value => {
    for (const key of [...value, "Enter"]) window.dispatchEvent(new KeyboardEvent("keydown", { key, code: key === "Enter" ? "Enter" : "", bubbles: true, cancelable: true }));
  }, text);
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
  await check(page, "staff", { noScroll: !phone(), scrollable: ["management-panel management-form"] });
});
test("メニュー管理", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="メニュー管理" subtitle="商品・価格・販売状態" manual="menu"><MenuManager/></Shell>, { hooksConfig: { path: "/menu", products, staff, currentStaff: manager } satisfies Fixtures });
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  await check(page, "menu", { noScroll: !phone(), scrollable: ["management-form"] });
});
test("売上管理", async ({ mount, page }) => {
  // 画面は今日の日付で開くので、集計結果も今日の日付で作る（日付を固定すると、日が変わったときに一致しない）。
  const today = businessDate(new Date());
  const day = Date.parse(`${today}T00:00:00+09:00`);
  const shifted = orders.map(o => ({ ...o, paidAt: o.paidAt === null ? null : day + 43_200_000 - (o.paidAt % 3_600_000) }));
  const report = { ...summarizeSales(shifted, day, day + 86_400_000), cancellations: summarizeCancellations([{ ...orders[1], fulfillmentStatus: "cancelled", cancelledAt: day + 3_600_000, cancelReason: "注文間違い", cancelStaffName: "佐藤" }], day, day + 86_400_000), from: today, to: today, generatedAt: day + 43_200_000 };
  await mount(<Shell tabbed title="売上管理" subtitle="日別・商品別の売上" manual="sales"><SalesManager/></Shell>, { hooksConfig: { path: "/sales", staff, currentStaff: manager, responses: { "/api/sales": report } } satisfies Fixtures });
  await expect(page.getByRole("button", { name: "今日" }), "今日の日付で開く").toHaveAttribute("aria-pressed", "true");
  await check(page, "sales");
  await page.getByRole("button", { name: "売上を集計・更新" }).click();
  await expect(page.getByRole("heading", { name: "担当者別売上" })).toBeVisible();
  await check(page, "sales-report");
});
test("調理管理", async ({ mount, page }) => {
  await mount(<Shell title="調理管理" subtitle="注文順に表示" fill manual="kitchen"><Kitchen/></Shell>, { hooksConfig: { role: "kitchen", orders, registerState: openState } satisfies Fixtures });
  await check(page, "kitchen", { noScroll: !phone() });
  // 品目の多い伝票（A-05 は5品）は、入るだけ出して残りを「ほか N 品」にし、ボタンが伝票からはみ出さない。
  const ticket = page.locator("article.ticket", { hasText: "A-05" });
  const more = ticket.locator(".ticket-more");
  if (await more.count()) {
    expect(await ticket.locator(".ticket-items > div").count(), "1品だけにならない").toBeGreaterThan(1);
    const [box, items] = await Promise.all([more.boundingBox(), ticket.locator(".ticket-items").boundingBox()]);
    expect(box!.y + box!.height, "「ほか N 品」が品目欄に収まる").toBeLessThanOrEqual(items!.y + items!.height + 1);
  }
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
  // 番号を入れると、その注文が開く（「01」は A-10〜A-19 もあるので、入力が止まってから開く）。
  await search.fill("01");
  await expect(page.getByRole("heading", { name: "A-01" })).toBeVisible({ timeout: 3_000 });
  await page.getByRole("button", { name: "割引を変更" }).click();
  await check(page, "cashier-discount-modal");
  await page.getByRole("dialog").getByRole("button", { name: "戻る" }).click();
  // スマートフォン幅では注文を選ぶと一覧が隠れるので、一覧に戻ってから探す。
  if (phone()) await page.getByRole("button", { name: "一覧に戻る" }).click();
  await search.fill(paid.callNumber.replace(/\D/g, ""));
  await expect(page.getByRole("heading", { name: paid.callNumber })).toBeVisible({ timeout: 3_000 });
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
  await expect(page.getByText("番号札をお取りになり、お呼出しまでお待ちください")).toBeVisible();
  await expect(page.getByText(/待ち状況を確認できます/)).toBeVisible();
  await expect(page.getByText("お会計（￥400）は商品のお受け取り時です。")).toBeVisible();
  await page.waitForTimeout(2000);
  await check(page, "kiosk-done", { noScroll: !phone() });
  // 注文画面に戻ったら、商品の枠を測り直して最初と同じ件数を並べる（以前は1件ずつになっていた）。
  await expect(page.locator(".product-grid")).toBeVisible({ timeout: 10_000 });
  if (!phone()) expect(await page.locator(".product-card").count(), "戻ったあとも複数の商品が並ぶ").toBeGreaterThan(1);
  await check(page, "kiosk-after-done", { noScroll: !phone() });
});

test("呼出表示", async ({ mount, page }) => {
  await mount(<Shell manual="monitor" title="お受け取り番号" subtitle="受付へお越しください" monitor fill><PickupMonitor/></Shell>, { hooksConfig: { role: "monitor", calls } satisfies Fixtures });
  await expect(page.getByRole("heading", { name: /お呼び出し中/ })).toBeVisible();
  await check(page, "monitor", { noScroll: true });
});

test("機器設定", async ({ mount, page }) => {
  const now = Date.now();
  await mount(<Shell tabbed fill title="機器設定" subtitle="レシートプリンタ・QRリーダー" manual="devices"><DeviceSettingsManager/></Shell>, { hooksConfig: { path: "/devices", staff, currentStaff: manager, printers: [{ id: "default", lastSeenAt: now - 5_000, waiting: 0 }] } satisfies Fixtures });
  await readyToScan(page);
  await expect(page.getByText("状態：接続中")).toBeVisible();
  await expect(page.getByRole("button", { name: "テスト印刷" })).toBeEnabled();
  // 読み取りテスト：リーダーはキーボードとして続けて文字を送り、Enter で終わる。
  await page.keyboard.type("KRC0123456789abcdef");
  await page.keyboard.press("Enter");
  await expect(page.locator(".scan-test").getByText(/番号札の QR です/)).toBeVisible();
  await check(page, "devices");
});
test("機器設定（オフ・担当者が責任者でない）", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="機器設定" subtitle="レシートプリンタ・QRリーダー" manual="devices"><DeviceSettingsManager/></Shell>, { hooksConfig: { path: "/devices", staff, currentStaff: clerk, devices: { printer: false, qrReader: false } } satisfies Fixtures });
  await expect(page.getByText("状態：オフ")).toBeVisible();
  await expect(page.getByRole("radio", { name: "オン（使う）" }).first()).toBeDisabled();
  await expect(page.getByText(/責任者だけが切り替えられます/)).toBeVisible();
  await check(page, "devices-off");
});
test("受付・会計（番号札の QR を読み取る）", async ({ mount, page }) => {
  const scanned = orders.map(o => o.id === "o5" ? { ...o, id: "order5abcdef" } : o);
  const target = scanned.find(o => o.id === "order5abcdef")!;
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders: scanned, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  await readyToScan(page);
  await page.keyboard.type("KRCorder5abcdef");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: target.callNumber })).toBeVisible();
  // スマートフォン幅では注文を選ぶと一覧（検索欄）が隠れる。
  if (!phone()) await expect(page.getByRole("textbox", { name: "呼出番号で検索" })).toHaveValue("");
  await page.keyboard.type("KRCnotfound123");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/読み取った番号札の注文が見つかりません/)).toBeVisible();
});

test("待ち状況（お客様のスマートフォン）", async ({ mount, page }) => {
  let status: object = { status: "queued", callNumber: "A-25", ahead: 3, waitMinutes: 12 };
  await page.route("**/api/wait/**", route => route.fulfill({ json: status }));
  await mount(<Shell title="待ち状況" subtitle="番号札の QR から" customerFacing><WaitStatusView ticket="KRCorder25"/></Shell>, { hooksConfig: { role: null } satisfies Fixtures });
  await expect(page.getByText("A-25")).toBeVisible();
  await expect(page.getByText(/あなたの前に/)).toContainText("3件");
  await expect(page.getByText("調理完了まで 約12分（目安）")).toBeVisible();
  await check(page, "wait-queued");
  // 調理が完了したら、画面を開き直したときにすぐ切り替わる。
  status = { status: "ready", callNumber: "A-25" };
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("heading", { name: "調理が完了しました" })).toBeVisible();
  await check(page, "wait-ready");
});

test("注文完了（番号札を印刷できなかった）", async ({ mount, page }) => {
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState, responses: {
    "/api/orders": { id: "o99", callNumber: "A-25", printing: true, printJobId: "job1" },
    "/api/printer/jobs": { status: "failed", code: "EPTR_REC_EMPTY" },
    "/api/staff/sign-in": { token: "t", staffId: "s1", staffName: "相澤", expiresAt: Date.now() + 3_600_000 },
  } } satisfies Fixtures });
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  await page.getByRole("button", { name: /注文内容を確認する/ }).click();
  await page.getByRole("button", { name: "注文を確定する" }).click();
  await expect(page.getByText("番号札を印刷しています…")).toBeVisible();
  await expect(page.getByText("番号札を印刷できませんでした")).toBeVisible({ timeout: 5_000 });
  await expect(page.getByText(/近くのスタッフをお呼びください/)).toBeVisible();
  await expect(page.getByText(/秒後に注文画面へ戻ります/), "スタッフが来るまで戻らない").toHaveCount(0);
  // 案内は少し遅れて浮き上がるので、出そろってから撮る。
  await page.waitForTimeout(1500);
  await check(page, "kiosk-print-failed");
  await page.getByRole("button", { name: /スタッフ用/ }).click();
  await page.getByRole("textbox", { name: "ID" }).fill("0001");
  await page.getByRole("textbox", { name: "パス" }).fill("2468");
  await page.getByRole("button", { name: "操作を選ぶ" }).click();
  await expect(page.getByRole("heading", { name: /A-25 の対応（担当：相澤）/ })).toBeVisible();
  await check(page, "kiosk-print-failed-staff");
  await page.getByRole("button", { name: "注文をキャンセル" }).click();
  await page.getByRole("button", { name: "キャンセルする" }).click();
  await expect(page.locator(".product-grid")).toBeVisible();
});
test("端末メニューは、受付・会計の画面を機能のまとまりごとに1枚、ほかは端末ごとに1枚", async ({ mount, page }) => {
  await mount(<Home/>, { hooksConfig: { role: "cashier" } satisfies Fixtures });
  const labels = await page.locator(".terminal-card h2").allTextContents();
  expect(labels).toEqual([...CASHIER_GROUPS.map(g => g.label), ...TERMINAL_SCREENS.map(s => s.label)]);
  // まとまりのカードは、そのまとまりの最初の画面を開き、中の画面の名前を添える。
  for (const [i, g] of CASHIER_GROUPS.entries()) {
    const card = page.locator(".terminal-card").nth(i);
    await expect(card).toHaveAttribute("href", screensOf(g.key)[0].href);
    for (const screen of screensOf(g.key)) await expect(card).toContainText(screen.label);
  }
});
test("使い方（画面の画像付き）", async ({ mount, page }) => {
  // 画面テストのサーバーは public を配信しないので、作った画像をそのまま返す。
  await page.route("**/manual/*.jpg", route => route.fulfill({ path: `public${new URL(route.request().url()).pathname}` }));
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  await page.getByRole("button", { name: "使い方" }).click();
  const image = page.getByRole("img", { name: "受付・会計：会計の画面" });
  await expect(image).toBeVisible();
  expect(await image.evaluate(el => (el as HTMLImageElement).naturalWidth), "画像を読み込めている").toBeGreaterThan(0);
  await image.scrollIntoViewIfNeeded();
  await check(page, "manual-dialog");
});

test("注文完了（プリンタがオンなのにつながっていない）", async ({ mount, page }) => {
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState, responses: {
    "/api/orders": { id: "o99", callNumber: "A-07", printing: false, printJobId: null, printProblem: "offline" },
    "/api/staff/sign-in": { token: "t", staffId: "s1", staffName: "相澤", expiresAt: Date.now() + 3_600_000 },
  } } satisfies Fixtures });
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  await page.getByRole("button", { name: /注文内容を確認する/ }).click();
  await page.getByRole("button", { name: "注文を確定する" }).click();
  // 待たずに、すぐスタッフを呼ぶ案内にする。
  await expect(page.getByText("番号札を印刷できませんでした")).toBeVisible({ timeout: 1_000 });
  await expect(page.getByText(/秒後に注文画面へ戻ります/)).toHaveCount(0);
  await page.getByRole("button", { name: /スタッフ用/ }).click();
  await page.getByRole("textbox", { name: "ID" }).fill("0001");
  await page.getByRole("textbox", { name: "パス" }).fill("2468");
  await page.getByRole("button", { name: "操作を選ぶ" }).click();
  await expect(page.getByText(/プリンタからの問い合わせがありません/)).toBeVisible();
  await page.getByRole("button", { name: "番号を伝えて注文画面に戻る" }).click();
  // お客様が控えられるよう、呼出番号を大きく見せてから戻る。
  const notice = page.getByRole("dialog", { name: "この番号でお呼びします" });
  await expect(notice).toContainText("A-07");
  await notice.getByRole("button", { name: "注文画面に戻る" }).click();
  await expect(page.locator(".product-grid")).toBeVisible();
});

test("セルフ注文（操作がないと最初に戻る）", async ({ mount, page }) => {
  await page.clock.install();
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState } satisfies Fixtures });
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  await page.clock.fastForward(61_000);
  await expect(page.getByRole("dialog", { name: "ご注文を続けますか？" })).toBeVisible();
  await check(page, "kiosk-idle");
  // 「続ける」を押せば、選んだ商品はそのまま残る。
  await page.getByRole("button", { name: "注文を続ける" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".cart-line")).toHaveCount(1);
  // 確認画面で離れても、応答がなければ取り消して最初に戻る。
  await page.getByRole("button", { name: /注文内容を確認する/ }).click();
  await page.clock.fastForward(61_000);
  await expect(page.getByRole("dialog", { name: "ご注文を続けますか？" })).toBeVisible();
  await page.clock.fastForward(16_000);
  await expect(page.locator(".kiosk-attract")).toBeVisible();
  await page.getByRole("button", { name: "タッチして注文をはじめる" }).click();
  await expect(page.locator(".product-grid")).toBeVisible();
  await expect(page.locator(".cart-empty")).toContainText("何にしましょうか？");
  await expect(page.locator(".cart-line")).toHaveCount(0);
});
test("調理管理（品目の合計と遅れている伝票）", async ({ mount, page }) => {
  // 注文の時刻（12:00 から2分おきにさかのぼる）に合わせて、時計を止めて撮る。
  await page.clock.setFixedTime(new Date("2026-10-19T12:00:00+09:00"));
  await mount(<Shell title="調理管理" subtitle="注文順に表示" fill manual="kitchen"><Kitchen/></Shell>, { hooksConfig: { role: "kitchen", orders, registerState: openState } satisfies Fixtures });
  const totals = page.getByLabel("調理待ちの品目の合計");
  await expect(totals.locator("li").first()).toContainText("焼きそば");
  // A-01 は2分前、A-05 は10分前、A-10 は20分前。
  await expect(page.locator("article.ticket", { hasText: "A-01" })).not.toHaveClass(/ticket-(warn|late)/);
  // スマートフォン幅では1ページの伝票が少なく、A-05 は次のページになる。
  if (!phone()) await expect(page.locator("article.ticket", { hasText: "A-05" })).toHaveClass(/ticket-warn/);
  await expect(page.locator("article.ticket", { hasText: "2時間" })).toHaveCount(0);
  await check(page, "kitchen-totals", { noScroll: !phone() });
});
test("受付・会計（一覧の絞り込み）", async ({ mount, page }) => {
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  const filter = page.getByRole("radiogroup", { name: "一覧の絞り込み" });
  await expect(filter.getByRole("radio", { name: /受け渡し前/ })).toHaveAttribute("aria-checked", "true");
  // 調理完了は4の倍数の番号（A-04, A-08, …）。
  await filter.getByRole("radio", { name: /受取待ち/ }).click();
  await expect(filter.getByRole("radio", { name: /受取待ち/ })).toContainText("6");
  await expect(page.locator(".order-row").first()).toContainText("A-04");
  for (const row of await page.locator(".order-row").all()) await expect(row).toContainText("調理完了");
  await check(page, "cashier-filter-ready", { noScroll: !phone() });
  await filter.getByRole("radio", { name: /未会計/ }).click();
  for (const row of await page.locator(".order-row").all()) await expect(row).toContainText("未会計");
});
test("メニュー管理（売り切れをすぐ切り替える）", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="メニュー管理" subtitle="商品・価格・販売状態" manual="menu"><MenuManager/></Shell>, { hooksConfig: { path: "/menu", products, staff, currentStaff: manager } satisfies Fixtures });
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  await page.getByRole("button", { name: "売り切れにする" }).click();
  await expect(page.getByText("「焼きそば」を売り切れにしました。")).toBeVisible();
  // 販売状態で売り切れにした商品は「販売を再開する」、残数0で売り切れの商品は残数を直す必要があるので出さない。
  const search = page.getByRole("textbox", { name: "商品名・カテゴリで検索" });
  await search.fill("チョコ");
  await page.getByRole("button", { name: /チョコバナナ/ }).first().click();
  await expect(page.getByRole("button", { name: "販売を再開する" })).toBeVisible();
  await check(page, "menu-resume", { noScroll: !phone(), scrollable: ["management-form"] });
  await search.fill("フランク");
  await page.getByRole("button", { name: /フランクフルト/ }).first().click();
  await expect(page.getByRole("button", { name: /売り切れにする|販売を再開する/ })).toHaveCount(0);
});
test("売上管理（期間のボタンですぐ集計）", async ({ mount, page }) => {
  const today = businessDate(new Date());
  const day = Date.parse(`${today}T00:00:00+09:00`);
  const report = { ...summarizeSales([], day, day + 86_400_000), cancellations: [], from: today, to: today, generatedAt: day };
  await mount(<Shell tabbed title="売上管理" subtitle="日別・商品別の売上" manual="sales"><SalesManager/></Shell>, { hooksConfig: { path: "/sales", staff, currentStaff: manager, responses: { "/api/sales": report } } satisfies Fixtures });
  await page.getByRole("button", { name: "昨日" }).click();
  await expect(page.getByRole("button", { name: "昨日" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "今日" }).click();
  await expect(page.getByText("この期間に会計完了した注文はありません。")).toBeVisible();
  await check(page, "sales-presets");
});
test("調理管理（新着の伝票）", async ({ mount, page }) => {
  // A-01 は 11:58 の注文。30秒後の時刻で開くと、A-01 だけが新着になる。
  await page.clock.setFixedTime(new Date("2026-10-19T11:58:30+09:00"));
  await mount(<Shell title="調理管理" subtitle="注文順に表示" fill manual="kitchen"><Kitchen/></Shell>, { hooksConfig: { role: "kitchen", orders, registerState: openState } satisfies Fixtures });
  await expect(page.locator("article.ticket", { hasText: "A-01" })).toHaveClass(/ticket-new/);
  await expect(page.locator("article.ticket", { hasText: "A-01" }).getByText("新着")).toBeVisible();
  await expect(page.locator("article.ticket-new")).toHaveCount(1);
  await expect(page.locator("article.ticket", { hasText: "A-01" }).getByText("たった今")).toBeVisible();
  // 伝票が浮き上がる動きが終わってから撮る。
  await page.waitForTimeout(600);
  await check(page, "kitchen-new", { noScroll: !phone() });
});
test("精算（受け渡し前の注文が残っていると精算できない）", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: openState, session, events, orders } satisfies Fixtures });
  await page.getByRole("tab", { name: "精算", exact: true }).click();
  await expect(page.getByRole("heading", { name: /精算の前に片付ける注文（24件）/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "精算する" }), "金種の入力と精算ボタンは出さない").toHaveCount(0);
  await check(page, "register-close-blocked", { noScroll: !phone() });
  // 未会計は責任者がまとめて取消できる。理由がないと確定できない。
  await page.getByRole("button", { name: /未会計 \d+件をまとめて取消/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "まとめて取り消す" })).toBeDisabled();
  await dialog.getByRole("textbox", { name: "取消理由" }).fill("営業終了までに来店なし");
  await check(page, "register-void-all");
  await dialog.getByRole("button", { name: "まとめて取り消す" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("精算（担当者が責任者でなければまとめて取消できない）", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: clerk, registerState: openState, session, events, orders } satisfies Fixtures });
  await page.getByRole("tab", { name: "精算", exact: true }).click();
  await expect(page.getByRole("button", { name: /まとめて取消/ })).toBeDisabled();
  await expect(page.getByText(/まとめて取消は責任者だけができます/)).toBeVisible();
});
test("精算（注文がすべて片付いていれば金種を入力して精算できる）", async ({ mount, page }) => {
  const done = orders.map(o => ({ ...o, fulfillmentStatus: "completed" as const, paymentStatus: "paid" as const }));
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: openState, session, events, orders: done } satisfies Fixtures });
  await page.getByRole("tab", { name: "精算", exact: true }).click();
  await expect(page.getByRole("button", { name: "精算する" })).toBeVisible();
  await expect(page.getByText(/精算の前に片付ける注文/)).toHaveCount(0);
});
test("受付・会計（精算後は前の営業の注文を出さない）", async ({ mount, page }) => {
  const previous = orders.slice(0, 5).map(o => ({ ...o, sessionId: "r0", fulfillmentStatus: "completed" as const, paymentStatus: "paid" as const }));
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders: previous, staff, currentStaff: clerk, registerState: closedState } satisfies Fixtures });
  await expect(page.locator(".order-row")).toHaveCount(0);
  await expect(page.getByText("精算済みの営業の注文は表示しません。「前の営業の注文を探す」から開けます。")).toBeVisible();
  await check(page, "cashier-after-close", { noScroll: !phone() });
});
test("受付・会計（今の営業の注文だけを出す）", async ({ mount, page }) => {
  const mixed = [
    ...orders.slice(0, 2).map(o => ({ ...o, id: `old-${o.id}`, callNumber: `A-9${o.id.slice(1)}`, sessionId: "r0", fulfillmentStatus: "completed" as const, paymentStatus: "paid" as const })),
    ...orders.slice(0, 3).map(o => ({ ...o, sessionId: "r1", fulfillmentStatus: "completed" as const, paymentStatus: "paid" as const })),
  ];
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders: mixed, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  // 受け渡しの済んだ注文は「アーカイブ」に出る。前の営業の分はそこにも出さない。
  const archive = page.getByRole("radiogroup", { name: "一覧の絞り込み" }).getByRole("radio", { name: /アーカイブ/ });
  await expect(archive).toContainText("3");
  await archive.click();
  await expect(page.locator(".order-row").first()).toBeVisible();
  await expect(page.locator(".order-row", { hasText: "A-91" })).toHaveCount(0);
});
test("レジ開け（前の営業の受け渡し前の注文が残っているとレジ開けできない）", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: closedState, orders: orders.slice(0, 4) } satisfies Fixtures });
  await expect(page.getByRole("heading", { name: /レジ開けの前に片付ける注文（4件）/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /レジ開けする/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /未会計 \d+件をまとめて取消/ })).toBeEnabled();
  await check(page, "register-open-blocked", { noScroll: !phone() });
});
test("精算の手順ガイド", async ({ mount, page }) => {
  const done = orders.map(o => ({ ...o, fulfillmentStatus: "completed" as const, paymentStatus: "paid" as const }));
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: openState, session, events, orders: done } satisfies Fixtures });
  await page.getByRole("tab", { name: "精算", exact: true }).click();
  const steps = page.getByRole("list", { name: "手順" });
  // 注文は片付いているので、いまの手順は Square の照合。
  await expect(steps.locator("li.done")).toHaveCount(1);
  await expect(steps.locator('[aria-current="step"]')).toHaveText(/Squareと照合/);
  await check(page, "register-close-guide", { noScroll: !phone() });
  // Square 売上（23,100円）がある営業は、アプリの売上を入れないと精算できない。
  await expect(page.getByRole("button", { name: "精算する" })).toBeDisabled();
  await page.getByRole("textbox", { name: "Squareアプリの売上" }).fill("22600");
  await expect(page.locator(".square-diff")).toContainText("−￥500");
  await expect(steps.locator("li.warn"), "差額がある手順は注意の色").toHaveAttribute("title", "Squareと照合");
  await expect(steps.locator('[aria-current="step"]')).toHaveText(/現金を数える/);
  await check(page, "register-close-square", { noScroll: !phone() });
  await page.getByRole("button", { name: "手順を見る" }).click();
  const dialog = page.getByRole("dialog", { name: "精算（レジ締め）の手順" });
  await expect(dialog.getByText("いまの手順")).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "過不足が出たとき" })).toBeVisible();
  await check(page, "register-close-guide-dialog");
});
test("点検（中間締め）の手順ガイド", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: openState, session, events, orders } satisfies Fixtures });
  await page.getByRole("tab", { name: "点検", exact: true }).click();
  await expect(page.getByRole("heading", { name: "点検（中間締め）" })).toBeVisible();
  await expect(page.getByRole("list", { name: "手順" }).locator('[aria-current="step"]')).toHaveText(/現金を数える/);
  await page.getByRole("button", { name: "手順を見る" }).click();
  await expect(page.getByRole("dialog", { name: "点検（中間締め）の手順" })).toBeVisible();
  await check(page, "register-check-guide-dialog");
});
test("テンキーの表示は、入力欄の値に合わせて変わる（テンキーと入力欄が別の部品でも）", async ({ mount, page }) => {
  test.skip(phone(), "スマートフォン幅ではテンキーを出さない");
  const done = orders.map(o => ({ ...o, fulfillmentStatus: "completed" as const, paymentStatus: "paid" as const }));
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: openState, session, events, orders: done } satisfies Fixtures });
  await page.getByRole("tab", { name: "精算", exact: true }).click();
  await page.getByRole("textbox", { name: "Squareアプリの売上" }).click();
  for (const key of ["2", "2", "6", "00"]) await page.locator(".keypad").getByRole("button", { name: key, exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Squareアプリの売上" })).toHaveValue("22600");
  await expect(page.locator(".keypad-display")).toContainText("22,600");
  await expect(page.locator(".square-diff")).toContainText("−￥500");
  // 金種の枚数も同じ。
  await page.getByRole("textbox", { name: /10,000/ }).first().click();
  await page.locator(".keypad").getByRole("button", { name: "3", exact: true }).click();
  await expect(page.locator(".keypad-display")).toContainText("3");
});
test("受付・会計（呼出番号の QR を、カーソルの位置に関係なく読む）", async ({ mount, page }) => {
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  await readyToScan(page);
  const search = page.getByRole("textbox", { name: "呼出番号で検索" });
  // 検索欄にカーソルがあっても、読み取った番号が欄に足されず、その注文が開く。
  await search.click();
  await page.keyboard.type("01"); await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "A-01" })).toBeVisible();
  if (!phone()) await expect(search).toHaveValue("");
  // 続けて読んでも「0120」にならず、次の注文に切り替わる。
  await page.keyboard.type("A-20"); await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "A-20" })).toBeVisible();
  if (!phone()) await expect(search).toHaveValue("");
  // カーソルが入力欄にないときも読む。
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.type("A07"); await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "A-07" })).toBeVisible();
  await page.keyboard.type("99"); await page.keyboard.press("Enter");
  await expect(page.getByText("読み取った呼出番号（A-99）の注文が見つかりません。受け渡し済みか、前の営業の番号です。")).toBeVisible();
});
test("受付・会計（検索欄の番号が1つの注文に決まったら開く）", async ({ mount, page }) => {
  test.skip(phone(), "スマートフォン幅では注文を選ぶと検索欄が隠れる");
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  const search = page.getByRole("textbox", { name: "呼出番号で検索" });
  // 「5」は続きの番号（A-50〜）がないので、すぐ開く。人が打っても読み取りとしては扱わない（文字は検索欄に入る）。
  await search.pressSequentially("5", { delay: 150 });
  await expect(page.getByRole("heading", { name: "A-05" })).toBeVisible();
  await expect(search).toHaveValue("");
  // 「1」は A-10〜A-19 もあるので、すぐには開かず、入力が止まってから A-01 を開く。
  await search.pressSequentially("1", { delay: 150 });
  await expect(search).toHaveValue("1");
  await expect(page.getByRole("heading", { name: "A-05" }), "まだ前の注文のまま").toBeVisible();
  await expect(page.getByRole("heading", { name: "A-01" })).toBeVisible({ timeout: 3_000 });
  // 「1」→「2」と続けて打てば A-12 を開く。
  await search.pressSequentially("12", { delay: 150 });
  await expect(page.getByRole("heading", { name: "A-12" })).toBeVisible();
});
test("受付・会計（日本語入力がオンの Windows でも呼出番号の QR を読む）", async ({ mount, page }) => {
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  await readyToScan(page);
  // IME がオンだと key が "Process" になる。押されたキーの位置（code）から読む。
  await page.evaluate(() => {
    for (const code of ["Digit0", "Digit5"]) window.dispatchEvent(new KeyboardEvent("keydown", { key: "Process", code, bubbles: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
  });
  await expect(page.getByRole("heading", { name: "A-05" })).toBeVisible();
});
test("受付・会計（番号札の URL の QR から呼出番号を取り出して選ぶ）", async ({ mount, page }) => {
  const scanned = orders.map(o => o.id === "o9" ? { ...o, id: "order9abcdef" } : o);
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders: scanned, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  await readyToScan(page);
  // お客様のスマートフォンでも開ける URL。リーダーの配列違いで「:」が「*」になっても読める。
  await page.keyboard.type("https*//krc-pos.example.com/wait/A-09-KRCorder9abcdef"); await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "A-09" })).toBeVisible();
  // 前の営業の番号札（注文IDが今の注文にない）は、同じ番号の別の注文を選ばない。
  await page.keyboard.type("https://krc-pos.example.com/wait/A-03-KRColdorder123"); await page.keyboard.press("Enter");
  await expect(page.getByText("読み取った番号札（A-03）の注文が見つかりません。受け渡し済みか、前の営業の番号札です。")).toBeVisible();
  await expect(page.getByRole("heading", { name: "A-09" }), "選んでいる注文はそのまま").toBeVisible();
});
test("点検（過不足があると確認してから記録し、点検レポートを出す）", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: openState, session, events, orders, responses: { "/api/register/check": { id: "e9", type: "check", amount: 81500, expected: 81600, difference: -100, createdAt: Date.now(), createdBy: "u", staffName: "相澤", denominations: {}, printed: true } } } satisfies Fixtures });
  await page.getByRole("tab", { name: "点検", exact: true }).click();
  await page.getByRole("textbox", { name: /10,000/ }).first().fill("8");
  await page.getByRole("button", { name: "点検を記録" }).click();
  const dialog = page.getByRole("dialog", { name: "過不足があります。このまま記録しますか？" });
  await expect(dialog).toBeVisible();
  await check(page, "register-check-mismatch");
  // 「数え直す」で戻れる。
  await dialog.getByRole("button", { name: "数え直す" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "点検を記録" }).click();
  await page.getByRole("button", { name: "このまま記録する" }).click();
  // 過不足があるときは、記録する内容の確認と合わせて2回確かめる。
  await page.getByRole("dialog", { name: "この内容で点検を記録しますか？" }).getByRole("button", { name: "これで確定する" }).click();
  const report = page.getByRole("dialog", { name: "点検レポート" });
  await expect(report.getByText("レシートプリンタで印刷しました。")).toBeVisible();
  await expect(report.locator("th", { hasText: "過不足" })).toBeVisible();
  await check(page, "register-check-report");
});
test("精算（過不足があると確認画面で数え直しを促す）", async ({ mount, page }) => {
  const done = orders.map(o => ({ ...o, fulfillmentStatus: "completed" as const, paymentStatus: "paid" as const }));
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: openState, session, events, orders: done } satisfies Fixtures });
  await page.getByRole("tab", { name: "精算", exact: true }).click();
  await page.getByRole("textbox", { name: "Squareアプリの売上" }).fill("22600");
  await page.getByRole("textbox", { name: /10,000/ }).first().fill("8");
  await page.getByRole("button", { name: "精算する" }).click();
  const dialog = page.getByRole("dialog", { name: "過不足があります。このまま精算しますか？" });
  await expect(dialog.getByText("Square差額")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "数え直す" })).toBeVisible();
  await check(page, "register-close-mismatch");
});
test("売上管理（印刷）", async ({ mount, page }) => {
  const today = businessDate(new Date());
  const day = Date.parse(`${today}T00:00:00+09:00`);
  const report = { ...summarizeSales([], day, day + 86_400_000), cancellations: [], from: today, to: today, generatedAt: day };
  await mount(<Shell tabbed title="売上管理" subtitle="日別・商品別の売上" manual="sales"><SalesManager/></Shell>, { hooksConfig: { path: "/sales", staff, currentStaff: manager, printers: [{ id: "default", lastSeenAt: Date.now(), waiting: 0 }], responses: { "/api/sales": report } } satisfies Fixtures });
  await page.getByRole("button", { name: "売上を集計・更新" }).click();
  await page.getByRole("button", { name: "レシートプリンタで印刷" }).click();
  await expect(page.getByText("売上レポートをレシートプリンタに送りました。")).toBeVisible();
});
test("クーポン（発行と一覧）", async ({ mount, page }) => {
  const now = Date.now(), today = businessDate(new Date());
  const coupons = [
    { id: "CPN-AAAA-BBBB-CCCC", type: "amount", value: 100, note: "2日目来場特典", validUntil: today, status: "active", issuedAt: now },
    { id: "CPN-DDDD-EEEE-FFFF", type: "percent", value: 10, note: "", validUntil: today, status: "used", issuedAt: now, usedAt: now, callNumber: "A-09" },
    { id: "CPN-GGGG-HHHH-JJJJ", type: "amount", value: 50, note: "", validUntil: "2026-01-01", status: "active", issuedAt: now },
  ];
  await mount(<Shell tabbed fill title="クーポン" subtitle="クーポンの発行・使用状況" manual="coupons"><CouponManager/></Shell>, { hooksConfig: { path: "/coupons", staff, currentStaff: manager, printers: [{ id: "default", lastSeenAt: now, waiting: 0 }], responses: { "/api/coupons": { coupons, codes: ["CPN-AAAA-BBBB-CCCC"], printed: true } } } satisfies Fixtures });
  const filter = page.getByRole("radiogroup", { name: "クーポンの絞り込み" });
  await expect(filter.getByRole("radio", { name: /未使用/ })).toContainText("1");
  await expect(page.locator(".coupon-row")).toHaveCount(1);
  await page.getByRole("textbox", { name: "割引額（円）" }).fill("100");
  await page.getByRole("textbox", { name: "枚数" }).fill("20");
  await page.getByRole("textbox", { name: "最低購入金額（円）" }).fill("1000");
  await check(page, "coupons", { noScroll: !phone() });
  await page.getByRole("button", { name: "¥100引きを20枚発行して印刷" }).click();
  await expect(page.getByRole("dialog", { name: "¥100引き × 20枚を発行しますか？" })).toBeVisible();
  await expect(page.getByText("¥1,000以上のお買い上げで使えます（割引前の合計で判定）。")).toBeVisible();
  await page.getByRole("button", { name: "発行する" }).click();
  await expect(page.getByText(/1枚を発行しました。レシートプリンタで印刷しています。/)).toBeVisible();
  // 未使用のクーポンは1枚ずつ印刷し直せる。
  await page.locator(".coupon-row").getByRole("button", { name: "再印刷" }).click();
  await expect(page.getByText("CPN-AAAA-BBBB-CCCC を印刷し直しています。")).toBeVisible();
  await filter.getByRole("radio", { name: /使用済み/ }).click();
  await expect(page.locator(".coupon-row")).toContainText("A-09");
  await expect(page.locator(".coupon-row").getByRole("button", { name: "再印刷" }), "使用済みは印刷し直せない").toHaveCount(0);
});
test("クーポン（プリンタが使えないときは発行できない）", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="クーポン" subtitle="クーポンの発行・使用状況" manual="coupons"><CouponManager/></Shell>, { hooksConfig: { path: "/coupons", staff, currentStaff: manager, responses: { "/api/coupons": { coupons: [] } } } satisfies Fixtures });
  await page.getByRole("textbox", { name: "割引額（円）" }).fill("100");
  await expect(page.getByRole("button", { name: /発行して印刷/ })).toBeDisabled();
  await expect(page.getByText(/レシートプリンタが使えないため発行できません/)).toBeVisible();
});
test("受付・会計（番号札 → クーポンの順に読むと割引が付き、先にクーポンを読むと案内を出す）", async ({ mount, page }) => {
  const scanned = orders.map(o => o.id === "o1" ? { ...o, id: "order1abcdef" } : o);
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders: scanned, staff, currentStaff: clerk, registerState: openState, responses: { "/api/orders/order1abcdef/coupon": { ok: true, label: "¥100引き", discount: 100, totalAmount: 700 } } } satisfies Fixtures });
  // 画面が出そろって読み取りを受け付けるようになってから読む。
  await expect(page.locator(".order-row").first()).toBeVisible();
  await page.waitForTimeout(100);
  await scan(page, "CPN-ABCD-EFGH-JKMN");
  await expect(page.getByText("先に受付番号（番号札の QR）を読み込んでください。")).toBeVisible();
  await scan(page, "https://pos.example.com/wait/A-01-KRCorder1abcdef");
  await expect(page.getByRole("heading", { name: "A-01" })).toBeVisible();
  await scan(page, "CPN-ABCD-EFGH-JKMN");
  await expect(page.getByText("A-01 にクーポン（¥100引き）を使いました。お会計は ￥700 です。")).toBeVisible();
});
test("受付・会計（前の営業の注文を探して領収書を出す）", async ({ mount, page }) => {
  const past = orders.slice(0, 3).map(o => ({ ...o, businessDate: "2026-10-18", sessionId: "r0", fulfillmentStatus: "completed" as const, paymentStatus: "paid" as const, paymentMethod: "cash" as const, paidAt: o.createdAt }));
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders: [], staff, currentStaff: clerk, registerState: closedState, responses: { "/api/orders/history": { orders: past, truncated: false } } } satisfies Fixtures });
  await page.getByRole("button", { name: /前の営業の注文を探す/ }).first().click();
  const dialog = page.getByRole("dialog", { name: "前の営業の注文" });
  await dialog.getByRole("button", { name: "探す" }).click();
  await expect(dialog.locator(".past-order-row")).toHaveCount(3);
  await dialog.getByRole("textbox", { name: "呼出番号（任意）" }).fill("2");
  await expect(dialog.locator(".past-order-row")).toHaveCount(1);
  await check(page, "cashier-past-orders");
  await dialog.locator(".past-order-row").click();
  await expect(dialog.getByRole("heading", { name: /A-02/ })).toBeVisible();
  await dialog.getByRole("button", { name: /領収書/ }).click();
  await expect(page.getByRole("dialog", { name: "領収書" })).toBeVisible();
});
test("受付・会計（QR が読めないときはクーポンのコードを入力して使う）", async ({ mount, page }) => {
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState, responses: { "/api/orders/o1/coupon": { ok: true, label: "¥100引き", discount: 100, totalAmount: 700 } } } satisfies Fixtures });
  await page.getByRole("button", { name: /A-01/ }).first().click();
  await page.getByRole("button", { name: "クーポン" }).click();
  const dialog = page.getByRole("dialog", { name: "クーポンのコードを入力" });
  await dialog.getByRole("textbox", { name: "コード" }).fill("cpn-abcd-efgh");
  await expect(dialog.getByRole("button", { name: "クーポンを使う" })).toBeDisabled();
  await expect(dialog.getByText("コードは CPN- と英数字12文字です。")).toBeVisible();
  await dialog.getByRole("textbox", { name: "コード" }).fill("cpn-abcd-efgh-jkmn");
  await check(page, "cashier-coupon-entry");
  await dialog.getByRole("button", { name: "クーポンを使う" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

 test("セルフ注文（未選択で60秒待つとwelcome・待ち時間を表示）", async ({ mount, page }) => {
  await page.clock.install();
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState, waitMinutes: 12 } satisfies Fixtures });
  await expect(page.locator(".product-grid")).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(page.locator(".kiosk-attract")).toBeVisible();
  await expect(page.locator(".kiosk-attract-wait")).toContainText("約12分");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await check(page, "kiosk-welcome", { noScroll: !phone() });
  await page.getByRole("button", { name: "タッチして注文をはじめる" }).click();
  await expect(page.locator(".product-grid")).toBeVisible();
  await page.clock.fastForward(30_000);
  await page.getByRole("button", { name: "すべて", exact: true }).click();
  await page.clock.fastForward(40_000);
  await expect(page.locator(".product-grid")).toBeVisible();
  await page.clock.fastForward(21_000);
  await expect(page.locator(".kiosk-attract")).toBeVisible();
});
test("決済待機（スマホ）", async ({ mount, page }) => {
  await page.evaluate(() => Object.defineProperty(navigator, "userAgent", { configurable: true, value: "iPhone" }));
  const now = Date.now();
  await mount(<Shell manual="cashier" title="決済待機" subtitle="PCから送られたSquare決済" fill><PaymentTerminal/></Shell>, { hooksConfig: { role: "cashier", relays: [] } satisfies Fixtures });
  await expect(page.getByRole("heading", { name: "決済待機中" })).toBeVisible();
  await check(page, "pay-waiting", { noScroll: true });
});
test("決済待機（スマホに依頼が届く）", async ({ mount, page }) => {
  await page.evaluate(() => Object.defineProperty(navigator, "userAgent", { configurable: true, value: "iPhone" }));
  const now = Date.now();
  await mount(<Shell manual="cashier" title="決済待機" subtitle="PCから送られたSquare決済" fill><PaymentTerminal/></Shell>, { hooksConfig: { role: "cashier", relays: [
    { id: "r1", orderId: "o2", callNumber: "A-02", amount: 1200, items: [{ name: "焼きそば", quantity: 2 }, { name: "ラムネ", quantity: 1 }], status: "waiting", createdAt: now, staffName: "佐藤" },
    { id: "r0", orderId: "o9", callNumber: "A-09", amount: 400, items: [{ name: "焼きそば", quantity: 1 }], status: "waiting", createdAt: now - 10 * 60_000, staffName: "佐藤" },
  ] } satisfies Fixtures });
  await expect(page.getByRole("heading", { name: "A-02" })).toBeVisible();
  await expect(page.getByText("￥1,200")).toBeVisible();
  await expect(page.getByText(/ほかに/), "5分を過ぎた依頼は出さない").toHaveCount(0);
  await check(page, "pay-request");
});
test("受付・会計（PCでSquareを選ぶとスマホへ送る）", async ({ mount, page }) => {
  test.skip(phone(), "スマートフォン幅は Square POS アプリを直接開く端末として扱う");
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState,
    relays: [{ id: "relay1", orderId: "o2", callNumber: "A-02", amount: 400, items: [], status: "waiting", createdAt: Date.now() }], responses: { "/api/payment-relays": { relayId: "relay9" } } } satisfies Fixtures });
  // 送っていない注文は、PC ではスマホへ送るボタンになる。
  await page.getByRole("button", { name: /A-01/ }).first().click();
  await page.getByRole("button", { name: "Squareで決済（スマホへ送る）" }).click();
  // 送った注文は、開くと待ちの状態と「取り消す」を出す（会計のボタンの代わり）。
  await page.getByRole("button", { name: /A-02/ }).first().click();
  await expect(page.getByText("スマホの決済待機画面に送りました")).toBeVisible();
  await expect(page.getByRole("button", { name: /Squareで決済|現金でお会計/ }), "送っている間は会計のボタンの代わりに案内を出す").toHaveCount(0);
  await check(page, "cashier-relay", { noScroll: true });
  await page.getByRole("button", { name: "取り消す" }).click();
});
