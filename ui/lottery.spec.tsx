import { test, expect } from "@playwright/experimental-ct-react";
import { LotterySettingsPanel } from "../src/components/lottery-settings";
import { OrderEditDialog } from "../src/components/order-edit";
import { Kitchen } from "../src/components/kitchen";
import { Cashier } from "../src/components/cashier";
import { Kiosk } from "../src/components/kiosk";
import { ReceiptPreview } from "../src/components/receipt-preview";
import { EMPTY_STORE } from "../src/lib/store/domain";
import { Shell } from "../src/components/ui";
import { products, staff, manager, openState, order } from "./data";
import type { Fixtures } from "./mocks/fixtures";
const code = "CPN-AAAA-BBBB-CCCC";
test("抽選設定で複数景品と確率を設定し、合計100%超を拒否する", async ({ mount, page }) => {
  await mount(<Shell title="抽選" subtitle=""><LotterySettingsPanel token={manager.token} allowed online/></Shell>, { hooksConfig: { products, responses: { "/api/coupons/lottery": { settings: null } } } satisfies Fixtures });
  await page.getByLabel("注文時に抽選する").check();
  await page.getByRole("button", { name: "景品を追加" }).click();
  await page.getByLabel("景品名", { exact: true }).fill("ドリンク賞");
  await page.getByLabel("無料で追加する商品").selectOption(products[0].id);
  await page.getByRole("button", { name: "景品を追加" }).click();
  await page.getByLabel("景品名", { exact: true }).nth(1).fill("100円賞");
  await page.getByLabel("景品の種類").nth(1).selectOption("amount");
  await page.getByLabel("当選確率（%）").nth(1).fill("10");
  await expect(page.getByRole("status")).toContainText("外れ：85%");
  await page.getByRole("button", { name: "抽選設定を保存" }).click();
  await expect(page.getByText("注文時の抽選設定を保存しました。")).toBeVisible();
  const posts = await page.evaluate(() => (window as any).__posts);
  expect(posts.filter((p: any) => p.path === "/api/coupons/lottery" && p.body.enabled).at(-1).body.prizes).toHaveLength(2);
  await page.getByLabel("当選確率（%）").first().fill("99");
  await page.getByRole("button", { name: "抽選設定を保存" }).click();
  await expect(page.getByRole("alert")).toContainText("100%以下");
  await page.screenshot({ path: test.info().outputPath("lottery-settings.png"), fullPage: true });
});
test("無料商品券だけの0円会計をコード入力から受け付ける", async ({ mount, page }) => {
  await mount(<Shell fill title="会計" subtitle=""><Cashier/></Shell>, { hooksConfig: { staff, currentStaff: manager, registerState: openState, responses: { "/api/coupons/redeem-gift": { orderId: "free1", callNumber: "A-02", totalAmount: 0 } } } satisfies Fixtures });
  await page.getByRole("button", { name: "無料商品券だけで0円会計" }).click();
  await page.getByLabel("無料商品券のコード").fill(code);
  await page.getByRole("button", { name: "無料商品1点で0円会計する" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const posts = await page.evaluate(() => (window as any).__posts);
  expect(posts.find((p: any) => p.path === "/api/coupons/redeem-gift").body).toEqual({ code, staffToken: manager.token });
});
test("注文完了で購入時発券と当選券の利用できる会計を区別する", async ({ mount, page }) => {
  await mount(<Shell fill customerFacing title="注文" subtitle=""><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products: [products[0]], registerState: openState, responses: { "/api/orders": { id: "o1", callNumber: "A-01", printing: false, coupon: "100円引き", lottery: { code, label: "ラムネ1点無料", printJobId: "job1" } }, "/api/printer/jobs": { status: "done" } } } satisfies Fixtures });
  await page.locator(".product-card").first().click();
  await page.getByRole("button", { name: "注文内容を確認する" }).click();
  await page.getByRole("button", { name: "注文を確定する" }).click();
  await expect(page.getByText("当選！ ラムネ1点無料")).toBeVisible();
  await expect(page.locator(".order-done")).toContainText("この会計で使えます");
  await expect(page.locator(".order-done")).toContainText("今回のお会計には使えません");
  await expect(page.getByRole("status", { name: "抽選当選のお知らせ" })).toContainText("3枚ともお取りください");
});
test("印刷見本で購入時発券と抽選券の大きな利用可否表示を切り替える", async ({ mount, page }) => {
  await mount(<ReceiptPreview store={EMPTY_STORE} logo={null} poweredBy={false}/>);
  await page.getByLabel("見本の種類").selectOption("campaign");
  await expect(page.getByText("この会計では使用できません", { exact: true })).toBeVisible();
  await page.getByLabel("見本の種類").selectOption("lottery");
  await expect(page.getByText("この会計で使用できます", { exact: true })).toBeVisible();
});


test("単独0円会計のダイアログでリーダーを読むと、選択中の注文には適用しない", async ({ mount, page }) => {
  await mount(<Shell fill title="会計" subtitle=""><Cashier/></Shell>, { hooksConfig: { staff, currentStaff: manager, registerState: openState, orders: [order(1)], devices: { qrReader: true, printer: false }, responses: { "/api/coupons/redeem-gift": { orderId: "free2", callNumber: "A-02", totalAmount: 0 } } } satisfies Fixtures });
  await page.locator(".order-row").first().click();
  await page.getByRole("button", { name: "無料商品券だけで0円会計" }).click();
  await page.keyboard.type(code, { delay: 1 }); await page.keyboard.press("Enter");
  await expect(page.getByLabel("無料商品券のコード")).toHaveValue(code);
  const before = await page.evaluate(() => (window as any).__posts ?? []);
  expect(before.filter((post: any) => post.path.includes("/coupon") || post.path.includes("redeem-gift"))).toHaveLength(0);
  await page.getByRole("button", { name: "無料商品1点で0円会計する" }).click();
  const after = await page.evaluate(() => (window as any).__posts);
  expect(after.find((post: any) => post.path === "/api/coupons/redeem-gift").body).not.toHaveProperty("orderId");
});


test("注文編集では通常品だけを変更し、無料商品は固定で残ると案内する", async ({ mount, page }) => {
  const paid = { productId: products[0].id, name: "通常品", price: 400, quantity: 1 };
  const gift = { ...paid, name: "無料品", price: 0, rewardCouponCode: code };
  await mount(<OrderEditDialog order={{ ...order(1), items: [paid, gift], giftCouponCodes: [code], totalAmount: 400 }} open staffToken={manager.token} enabled onClose={() => {}} onSaved={() => {}}/>, { hooksConfig: { products } satisfies Fixtures });
  await expect(page.getByText(/無料商品券の品目（無料品）/)).toBeVisible();
  await expect(page.getByRole("button", { name: "無料品を1つ増やす" })).toHaveCount(0);
  await page.getByRole("button", { name: "通常品を1つ増やす" }).click();
  await page.getByRole("button", { name: "この内容に変更する" }).click();
  const posts = await page.evaluate(() => (window as any).__posts);
  expect(posts.at(-1).body.items).toEqual([{ productId: products[0].id, quantity: 2 }]);
});


test("厨房で同じ商品の通常品と無料品を別々に表示する", async ({ mount, page }) => {
  const errors: string[] = [];
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  const paid = { productId: products[0].id, name: "通常品", price: 400, quantity: 1 };
  await mount(<Shell fill title="調理" subtitle=""><Kitchen/></Shell>, { hooksConfig: { role: "kitchen", orders: [{ ...order(1), items: [paid, { ...paid, name: "無料品", price: 0, rewardCouponCode: code }], kitchenStatus: "queued" }] } satisfies Fixtures });
  await expect(page.getByText("通常品", { exact: true })).toBeVisible();
  await expect(page.getByText("無料品", { exact: true })).toBeVisible();
  expect(errors.some(error => /same key|unique.*key/i.test(error))).toBe(false);
});
