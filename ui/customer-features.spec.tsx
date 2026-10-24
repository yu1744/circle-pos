import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { Kiosk } from "../src/components/kiosk";
import { MenuManager } from "../src/components/menu-manager";
import { StaffExit } from "../src/components/staff-exit";
import { TicketTrouble } from "../src/components/kiosk-ticket";
import { CampaignPanel } from "../src/components/coupon-campaign";
import { DEFAULT_CAMPAIGN } from "../src/lib/coupons/campaign";
import { CustomerAlertNotices } from "../src/components/customer-alert-notices";
import { SurveyForm } from "../src/components/survey";
import { SurveyInvitation } from "../src/components/survey";
import { SurveyManager } from "../src/components/survey-manager";
import { manager, products, staff, openState } from "./data";
import type { Fixtures } from "./mocks/fixtures";

const product = { ...products[0], name: "クレープ", price: 400, options: [{ id: "choco", name: "チョコレート", price: 0 }, { id: "cream", name: "ホイップ", price: 50 }] };
test("無料・有料を1つ選び、オプション別にカートへ追加して注文できる", async ({ mount, page }) => {
  await mount(<Shell fill customerFacing manual="kiosk" title="セルフ注文" subtitle=""><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products: [product], registerState: openState, responses: { "/api/orders": { id: "o", callNumber: "A-01", printing: false } } } satisfies Fixtures });
  for (const label of [/チョコレート/, /ホイップ/]) {
    await page.locator(".product-card").first().click();
    await page.getByLabel(label).check();
    await page.getByRole("button", { name: "この内容で追加" }).click();
  }
  await expect(page.locator(".cart-lines")).toContainText("チョコレート");
  await expect(page.locator(".cart-total")).toContainText("850");
  await page.getByRole("button", { name: "注文内容を確認する" }).click();
  await page.getByRole("button", { name: "注文を確定する" }).click();
  const posts = await page.evaluate(() => (window as unknown as { __posts: { path: string; body: unknown }[] }).__posts);
  expect(posts.find(post => post.path === "/api/orders")?.body).toMatchObject({ items: [{ productId: product.id, optionId: "choco", quantity: 1 }, { productId: product.id, optionId: "cream", quantity: 1 }] });
});
test("商品設定のオプションを保存できる", async ({ mount, page }) => {
  await mount(<Shell tabbed fill manual="menu" title="メニュー管理" subtitle=""><MenuManager/></Shell>, { hooksConfig: { path: "/menu", products: [product], staff, currentStaff: manager } satisfies Fixtures });
  await page.locator(".management-product").first().click();
  await expect(page.getByLabel("オプション名", { exact: true }).first()).toHaveValue("チョコレート");
  await page.getByLabel("ホイップの追加料金").fill("70");
  await page.getByRole("button", { name: "商品を保存", exact: true }).click();
  const posts = await page.evaluate(() => (window as unknown as { __posts: { path: string; body: unknown }[] }).__posts);
  expect(posts.find(post => post.path === `/api/products/${product.id}`)?.body).toMatchObject({ options: [{ id: "choco", price: 0 }, { id: "cream", price: 70 }] });
});
test("スタッフ確認後にプリンタ状態が見え、確認前には問い合わせない", async ({ mount, page }) => {
  await mount(<TicketTrouble order={{ id: "o", callNumber: "A-01" }} problem="offline" onFinished={() => {}} onReprinted={() => {}}/>, { hooksConfig: { role: "kiosk", responses: {
    "/api/staff/sign-in": { token: "a".repeat(64), staffName: "相澤" }, "/api/printer/status": { enabled: true, printers: [{ id: "default", lastSeenAt: Date.now() - 60000, waiting: 2, lastError: "EPTR_REC_EMPTY", lastErrorAt: Date.now() - 60000 }] },
  } } satisfies Fixtures });
  await expect(page.getByLabel("プリンタの状態", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /スタッフ用/ }).click();
  await page.getByRole("textbox", { name: "ID", exact: true }).fill("0001");
  await page.getByRole("textbox", { name: "パス", exact: true }).fill("2468");
  await page.getByRole("button", { name: "操作を選ぶ" }).click();
  await expect(page.getByLabel("プリンタの状態", { exact: true })).toContainText("最終問い合わせ");
  await expect(page.getByLabel("プリンタの状態", { exact: true })).toContainText("用紙がありません");
  await expect(page.getByLabel("プリンタの状態", { exact: true })).toContainText("2件");
});
test("お客様画面のエラー通知を表示し、閉じると同じ通知は再表示しない", async ({ mount, page }) => {
  await page.clock.install();
  const alerts = [{ id: "t", eventId: "event-1", source: "kiosk", message: "番号札を印刷できませんでした", callNumber: "A-01", updatedAt: Date.now() }];
  const config = { role: "cashier", responses: { "/api/customer-alerts": { alerts } } } satisfies Fixtures;
  const component = await mount(<CustomerAlertNotices/>, { hooksConfig: config });
  await expect(page.getByRole("alert")).toContainText("A-01");
  await page.getByRole("button", { name: "お知らせを閉じる" }).click();
  await page.clock.runFor(5500);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await component.unmount();
  await mount(<CustomerAlertNotices/>, { hooksConfig: config });
  await page.clock.runFor(5500);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.evaluate(alerts => (window as unknown as { __updateFixtures: (value: unknown) => void }).__updateFixtures({ responses: { "/api/customer-alerts": { alerts } } }), [{ ...alerts[0], eventId: "event-2" }]);
  await page.clock.runFor(5500);
  await expect(page.getByRole("alert")).toContainText("A-01");
});
test("発券条件を追加して別のクーポンを設定できる", async ({ mount, page }) => {
  await mount(<Shell title="クーポン" subtitle=""><CampaignPanel staffToken={manager.token} allowed online/></Shell>, { hooksConfig: { products: [product] } satisfies Fixtures });
  await page.getByRole("button", { name: "条件を追加" }).click();
  await page.getByLabel("条件名", { exact: true }).fill("クレープ2個で次回200円引き");
  await page.getByRole("radio", { name: "発券する", exact: true }).click();
  await page.getByRole("checkbox", { name: product.name, exact: true }).check();
  await page.getByRole("textbox", { name: "発券する割引の値", exact: true }).fill("200");
  await page.getByRole("button", { name: "購入時の発券の設定を保存" }).click();
  const posts = await page.evaluate(() => (window as unknown as { __posts: { path: string; body: { rules?: { name: string; campaign: { coupon: { value: number } } }[] } }[] }).__posts);
  expect(posts.find(post => post.path === "/api/coupons/campaign")?.body.rules?.at(-1)).toMatchObject({ name: "クレープ2個で次回200円引き", campaign: { coupon: { value: 200 } } });
});
test("発券条件を削除でき、追加して保存していない条件は取り消せる。条件の行は設定のフォームと同じ幅", async ({ mount, page }) => {
  const rule = (id: string, name: string) => ({ ...DEFAULT_CAMPAIGN, enabled: true, minQuantity: 2, productIds: [product.id], id, name, issued: 0 });
  await mount(<Shell title="クーポン" subtitle=""><CampaignPanel staffToken={manager.token} allowed online/></Shell>, { hooksConfig: { products: [product], campaign: { rules: [rule("r1", "条件1"), rule("r2", "条件2")] } } satisfies Fixtures });
  await page.getByRole("button", { name: "条件を追加" }).click();
  await expect(page.getByRole("button", { name: "この条件を削除" })).toHaveCount(0);
  await page.getByRole("button", { name: "追加をやめる" }).click();
  await expect(page.getByLabel("編集する発券条件")).toHaveValue("r1");
  await page.getByLabel("編集する発券条件").selectOption("r2");
  await page.getByRole("button", { name: "この条件を削除" }).click();
  const dialog = page.getByRole("dialog", { name: "「条件2」を削除しますか？" });
  await expect(dialog).toContainText("すでに発券したクーポンは、そのまま使えます");
  await dialog.getByRole("button", { name: "削除する" }).click();
  await expect(dialog).toBeHidden();
  const posts = await page.evaluate(() => (window as unknown as { __posts: { path: string; body: { rules?: { id: string }[] } }[] }).__posts);
  expect(posts.filter(post => post.path === "/api/coupons/campaign").at(-1)?.body.rules?.map(r => r.id)).toEqual(["r1"]);
  await expect(page.getByLabel("編集する発券条件").locator("option")).toHaveCount(1);
  const [toolbar, form] = await Promise.all([page.locator(".campaign-rule-toolbar").boundingBox(), page.locator(".campaign-panel").boundingBox()]);
  if (page.viewportSize()!.width > 1000) expect(Math.abs(toolbar!.width - form!.width), "条件の行と設定のフォームの幅がそろう").toBeLessThan(2);
});
test("アンケートを送信し、同じ番号札では回答済みを表示する", async ({ mount, page }) => {
  let payload: Record<string, unknown> | null = null;
  await page.route("**/api/surveys", route => { payload = route.request().postDataJSON(); return route.fulfill({ json: { ok: true } }); });
  const component = await mount(<SurveyForm ticket="A-01-KRCorder1"/>);
  await page.getByRole("radio", { name: "5", exact: true }).check();
  await expect(page.getByRole("button", { name: "回答を送信" }), "学科を選ぶまで送信できない").toBeDisabled();
  await page.getByRole("radio", { name: "ゲーム学科", exact: true }).check();
  await page.getByRole("checkbox", { name: "販売商品" }).check();
  await page.getByRole("checkbox", { name: "その他" }).check();
  await expect(page.getByRole("button", { name: "回答を送信" }), "「その他」は内容を書くまで送信できない").toBeDisabled();
  await page.getByLabel("「その他」の内容").fill("待ち時間が短い");
  await page.getByLabel("ご意見・ご感想（任意）").fill("また来ます");
  await page.getByRole("button", { name: "回答を送信" }).click();
  await expect(page.getByRole("heading", { name: "ご協力ありがとうございました" })).toBeVisible();
  expect(payload).toMatchObject({ department: "game", rating: 5, reasons: ["products", "other"], reasonOther: "待ち時間が短い", comment: "また来ます", ticket: "A-01-KRCorder1" });
  expect(payload, "「また利用したいか」は聞かない").not.toHaveProperty("returnVisit");
  await component.unmount();
  await mount(<SurveyForm ticket="A-01-KRCorder1"/>);
  await expect(page.getByRole("heading", { name: "ご協力ありがとうございました" })).toBeVisible();
});

test("アンケートの回答の横に回答ページの見本を出し、見本は送信も回答済みの記録もしない", async ({ mount, page }) => {
  let sent = 0;
  await page.route("**/api/surveys", route => { sent++; return route.fulfill({ json: { ok: true } }); });
  await mount(<Shell tabbed manual="overview" title="アンケート" subtitle="お客様からの回答"><SurveyManager/></Shell>, { hooksConfig: { path: "/surveys", staff, currentStaff: manager,
    responses: { "/api/surveys": { responses: [{ id: "r1", department: "design", rating: 4, reasons: ["design", "other"], reasonOther: "看板", comment: "おいしかった", createdAt: 0, callNumber: "A-01" }] } } } satisfies Fixtures });
  await expect(page.locator(".survey-response-list")).toContainText("おいしかった");
  await expect(page.locator(".survey-response-list")).toContainText("デザイン学科・4 / 5");
  await expect(page.locator(".survey-response-list")).toContainText("理由：デザイン、その他（看板）");
  for (const label of ["システム", "販売商品", "デザイン", "その他"]) await expect(page.getByRole("region", { name: "回答ページの見本" }).getByRole("checkbox", { name: label })).toBeVisible();
  const preview = page.getByRole("region", { name: "回答ページの見本" });
  await expect(preview.getByText("満足度を教えてください")).toBeVisible();
  await expect(preview.getByText("また利用したいですか？")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("survey-preview.png"), fullPage: true });
  for (const label of ["IT学科", "デザイン学科", "ゲーム学科", "建築学科"]) await expect(preview.getByRole("radio", { name: label, exact: true })).toBeVisible();
  await preview.getByRole("radio", { name: "建築学科", exact: true }).check();
  await preview.getByRole("radio", { name: "5", exact: true }).check();
  await preview.getByRole("button", { name: "回答を送信" }).click();
  await expect(preview.getByRole("heading", { name: "ご協力ありがとうございました" })).toBeVisible();
  expect(sent, "見本からは送信しない").toBe(0);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("krc-survey-completed")))).toEqual([]);
  await preview.getByRole("button", { name: "見本を最初から" }).click();
  await expect(preview.getByRole("radio", { name: "5", exact: true })).not.toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

test("アンケートの集計：回答数・平均・分布・学科別・理由を出す", async ({ mount, page }) => {
  const summary = { count: 12, average: 3.8, ratings: [1, 1, 2, 3, 5],
    departments: [{ key: "it", count: 5, average: 4.2 }, { key: "design", count: 3, average: 3.7 }, { key: "game", count: 4, average: 3.3 }, { key: "architecture", count: 0, average: null }],
    reasons: [{ key: "system", total: 6, byGroup: { satisfied: 5, neutral: 0, dissatisfied: 1 } }, { key: "products", total: 4, byGroup: { satisfied: 3, neutral: 1, dissatisfied: 0 } }, { key: "design", total: 2, byGroup: { satisfied: 1, neutral: 0, dissatisfied: 1 } }, { key: "other", total: 1, byGroup: { satisfied: 0, neutral: 0, dissatisfied: 1 } }] };
  await mount(<Shell tabbed manual="overview" title="アンケート" subtitle="お客様からの回答"><SurveyManager/></Shell>, { hooksConfig: { path: "/surveys", staff, currentStaff: manager,
    responses: { "/api/surveys": { summary, responses: [{ id: "r1", department: "it", rating: 5, comment: "", createdAt: 0 }] } } } satisfies Fixtures });
  const panel = page.getByRole("region", { name: "アンケートの集計" });
  await expect(panel).toContainText("12件");
  await expect(panel).toContainText("3.8 / 5");
  await expect(panel.locator(".survey-bar").first()).toContainText("5（満足）");
  await expect(panel.locator(".survey-bar").first()).toContainText("5件");
  await expect(panel.getByRole("row", { name: /IT学科/ })).toContainText("4.2 / 5");
  await expect(panel.getByRole("row", { name: /建築学科/ })).toContainText("—");
  await expect(panel.getByRole("row", { name: /システム/ }).locator("td")).toHaveText(["5件", "0件", "1件", "6件"]);
  await page.screenshot({ path: test.info().outputPath("survey-summary.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

test("アンケートの案内は閉じられ、同じセッションでは繰り返し開かない", async ({ mount, page }) => {
  await page.clock.install();
  const component = await mount(<SurveyInvitation ticket="A-01-KRCinvitation"/>);
  await page.clock.runFor(1100);
  await expect(page.getByRole("heading", { name: "アンケートにご協力ください" })).toBeVisible();
  await page.getByRole("button", { name: "今は回答しない" }).click();
  await component.unmount();
  await mount(<SurveyInvitation ticket="A-01-KRCinvitation"/>);
  await page.clock.runFor(1100);
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "アンケートに協力する" }).click();
  await expect(page.getByRole("button", { name: "回答を送信" })).toBeVisible();
});

test("セール価格はカード・カート・確認画面で一致し、対象外表示を強調する", async ({ mount, page }) => {
  await mount(<Shell fill customerFacing manual="kiosk" title="セルフ注文" subtitle=""><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products: [{ ...products[0], price: 500, salePrice: 100, couponExcluded: true }], registerState: openState } satisfies Fixtures });
  const card = page.locator(".product-card").first();
  await expect(card.locator(".product-price strong")).toContainText("100");
  await expect(card.locator(".product-price s")).toContainText("500");
  expect(await card.locator(".coupon-excluded").evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(14);
  await card.click();
  await expect(page.locator(".cart-total strong")).toContainText("100");
  await page.getByRole("button", { name: "注文内容を確認する" }).click();
  await expect(page.locator(".cart-total strong")).toContainText("100");
});

test("番号札のないアンケートは回答を送信できず、番号札から開く案内を出す", async ({ mount, page }) => {
  let sent = 0;
  await page.route("**/api/surveys", route => { sent++; return route.fulfill({ json: { ok: true } }); });
  await mount(<SurveyForm/>);
  await expect(page.getByRole("heading", { name: "番号札のQRから開いてください" })).toBeVisible();
  await expect(page.getByRole("button", { name: "回答を送信" })).toHaveCount(0);
  expect(sent).toBe(0);
});
