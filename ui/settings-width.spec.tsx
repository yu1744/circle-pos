import { test, expect } from "@playwright/experimental-ct-react";
import { MenuManager } from "../src/components/menu-manager";
import { CouponManager } from "../src/components/coupons";
import { Shell } from "../src/components/ui";
import { products, staff, manager } from "./data";
import type { Fixtures } from "./mocks/fixtures";
async function sameRow(buttons: import("@playwright/test").Locator) {
  const boxes = await buttons.evaluateAll(elements => elements.map(element => ({ y: element.getBoundingClientRect().top, width: element.getBoundingClientRect().width })));
  expect(boxes).toHaveLength(3);
  expect(Math.max(...boxes.map(box => box.y)) - Math.min(...boxes.map(box => box.y))).toBeLessThan(2);
  expect(boxes.every(box => box.width > 80)).toBe(true);
}
test("メニューの3項目を横に並べ、おすすめ設定が本文の幅を使う", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="メニュー管理" subtitle=""><MenuManager/></Shell>, { hooksConfig: { path: "/menu", products, staff, currentStaff: manager } satisfies Fixtures });
  const tabs = page.getByRole("radiogroup", { name: "メニュー管理の表示" });
  await sameRow(tabs.getByRole("radio"));
  await tabs.getByRole("radio", { name: "おすすめ設定" }).click();
  const panel = page.locator(".management-panel").filter({ has: page.getByRole("heading", { name: "カテゴリからおすすめする商品" }) });
  const width = (await panel.boundingBox())!.width;
  const bodyWidth = await page.locator(".page-body").evaluate(element => element.clientWidth - parseFloat(getComputedStyle(element).paddingLeft) - parseFloat(getComputedStyle(element).paddingRight));
  expect(width).toBeGreaterThan(bodyWidth * .96);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("recommendations-full-width.png"), fullPage: true });
});
test("クーポンの3項目を横に並べ、抽選は全幅で景品を並べる", async ({ mount, page }) => {
  const prizes = [{ id: "a", name: "商品賞", probability: 5, type: "product", value: 0, productId: products[0].id }, { id: "b", name: "100円賞", probability: 10, type: "amount", value: 100 }];
  await mount(<Shell tabbed fill title="クーポン" subtitle=""><CouponManager/></Shell>, { hooksConfig: { path: "/coupons", products, staff, currentStaff: manager, responses: { "/api/coupons": { coupons: [] }, "/api/coupons/lottery": { settings: { enabled: true, validDays: 1, prizes } } } } satisfies Fixtures });
  const tabs = page.getByRole("radiogroup", { name: "クーポンの表示" });
  await sameRow(tabs.getByRole("radio"));
  await tabs.getByRole("radio", { name: "注文時の抽選" }).click();
  await expect(page.getByLabel("景品名", { exact: true })).toHaveCount(2);
  const panel = page.locator("section.management-panel").filter({ has: page.getByRole("heading", { name: "注文時の抽選" }) });
  const bodyWidth = await page.locator(".page-body").evaluate(element => element.clientWidth - parseFloat(getComputedStyle(element).paddingLeft) - parseFloat(getComputedStyle(element).paddingRight));
  expect((await panel.boundingBox())!.width).toBeGreaterThan(bodyWidth * .96);
  await expect(page.locator(".keypad-dock")).toHaveCount(0);
  if (page.viewportSize()!.width >= 900) {
    const fields = page.getByLabel("景品名", { exact: true });
    expect(Math.abs((await fields.nth(0).boundingBox())!.y - (await fields.nth(1).boundingBox())!.y)).toBeLessThan(2);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("lottery-full-width.png"), fullPage: true });
});
