import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { MenuManager } from "../src/components/menu-manager";
import { CouponManager } from "../src/components/coupons";
import { Cashier } from "../src/components/cashier";
import { Kiosk } from "../src/components/kiosk";
import type { Fixtures } from "./mocks/fixtures";
import { manager, openState, orders, products, staff } from "./data";

/** クーポンの対象外の商品（メニュー管理で指定）と、率のクーポンの最大割引額。 */
const posts = (page: Page) => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts ?? []);

test("メニュー管理：商品をクーポンの対象外にでき、一覧にも出る。外して保存もできる", async ({ mount, page }) => {
  const list = products.map(p => p.id === "p0" ? { ...p, couponExcluded: true } : p);
  await mount(<Shell tabbed fill title="メニュー管理" subtitle="商品・価格・販売状態" manual="menu"><MenuManager/></Shell>, { hooksConfig: { path: "/menu", products: list, staff, currentStaff: manager } satisfies Fixtures });
  const row = page.locator(".management-product").filter({ hasText: products[0].name });
  await expect(row).toContainText("クーポン対象外");
  await row.click();
  const checkbox = page.getByLabel(/クーポンの対象外/);
  await expect(checkbox).toBeChecked();
  await page.screenshot({ path: "test-results/coupon-rules-menu.png" });
  await checkbox.uncheck();
  await page.getByRole("button", { name: "商品を保存" }).click();
  await expect(page.getByRole("status").filter({ hasText: "商品を保存しました。" })).toBeVisible();
  expect((await posts(page)).find(p => p.path === `/api/products/${products[0].id}`)?.body).toMatchObject({ couponExcluded: false });
});

test("クーポン：率のときだけ最大割引額を入れられ、券の表示と発行に反映する", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="クーポン" subtitle="クーポンの発行・使用状況" manual="coupons"><CouponManager/></Shell>, { hooksConfig: { path: "/coupons", staff, currentStaff: manager, printers: [{ id: "default", lastSeenAt: Date.now() + 3_600_000, waiting: 0 }], devices: { printer: true }, responses: { "/api/coupons": { coupons: [], codes: ["CPN-AAAA-BBBB-CCCC"], printed: true } } } satisfies Fixtures });
  await expect(page.getByLabel("最大割引額（円）")).toHaveCount(0);
  await page.getByRole("radio", { name: "率（%）" }).click();
  await page.getByLabel("割引率（%）").fill("20");
  await page.getByLabel("最大割引額（円）").fill("500");
  await page.screenshot({ path: "test-results/coupon-rules-issue.png" });
  await page.getByRole("button", { name: /20%引き（最大¥500）を10枚発行して印刷/ }).click();
  await expect(page.getByRole("dialog")).toContainText("最大 ¥500 まで");
  await page.getByRole("button", { name: "発行する" }).click();
  await expect.poll(async () => (await posts(page)).find(p => (p.body as { action?: string }).action === "issue")?.body).toMatchObject({ type: "percent", value: 20, maxDiscount: 500 });
});

test("受付・会計：クーポンの対象外の品目に印を出す", async ({ mount, page }) => {
  const target = orders.find(o => o.paymentStatus === "unpaid" && o.items.length > 1)!;
  const withCoupon = orders.map(o => o.id === target.id ? { ...o, items: o.items.map((i, n) => n === 1 ? { ...i, discountExcluded: true } : i), discountAmount: 50, discountReason: "クーポン 10%引き", couponCode: "CPN-AAAA-BBBB-CCCC" } : o);
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders: withCoupon, staff, currentStaff: manager, registerState: openState } satisfies Fixtures });
  await page.getByLabel("呼出番号で検索").fill(String(Number(target.callNumber.replace(/\D/g, ""))));
  const rows = page.locator(".order-detail-panel .detail-items > div");
  await expect(rows.nth(1).getByText("クーポン対象外")).toBeVisible();
  await expect(rows.nth(0).getByText("クーポン対象外")).toHaveCount(0);
  await page.screenshot({ path: "test-results/coupon-rules-cashier.png" });
});

test("セルフ注文：クーポンの対象外の商品には「クーポン対象外」と出す", async ({ mount, page }) => {
  const list = products.map(p => p.id === "p0" ? { ...p, couponExcluded: true } : p);
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products: list, registerState: openState } satisfies Fixtures });
  await expect(page.locator(".product-card").filter({ hasText: products[0].name }).getByText("クーポン対象外")).toBeVisible();
  await expect(page.locator(".product-card").filter({ hasText: products[1].name }).getByText("クーポン対象外")).toHaveCount(0);
  await page.screenshot({ path: "test-results/coupon-rules-kiosk.png" });
});
