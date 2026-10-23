import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { MenuManager } from "../src/components/menu-manager";
import { Kiosk } from "../src/components/kiosk";
import type { Fixtures } from "./mocks/fixtures";
import { manager, openState, products, staff } from "./data";

test("商品の調理有無を変更して保存でき、未設定・新規商品は調理あり", async ({ mount, page }) => {
  await mount(<Shell title="メニュー管理" subtitle="" manual="menu" tabbed fill><MenuManager/></Shell>, { hooksConfig: { products: [products[0]], staff, currentStaff: manager } satisfies Fixtures });
  await page.locator(".management-product").first().click();
  await expect(page.getByLabel("調理の有無")).toHaveValue("true");
  await page.getByLabel("調理の有無").selectOption("false");
  await page.getByRole("button", { name: "商品を保存", exact: true }).click();
  await expect(page.getByText("商品を保存しました。", { exact: true })).toBeVisible();
  const sent = await page.evaluate(() => (window as unknown as { __posts: { body: { requiresCooking?: boolean } }[] }).__posts);
  expect(sent.at(-1)?.body.requiresCooking).toBe(false);
  await page.getByRole("button", { name: "商品を追加", exact: true }).click();
  await expect(page.getByLabel("調理の有無")).toHaveValue("true");
});

test("売り切れ切替で調理なしの設定を保つ", async ({ mount, page }) => {
  await mount(<Shell title="メニュー管理" subtitle="" manual="menu" tabbed fill><MenuManager/></Shell>, { hooksConfig: { products: [{ ...products[0], requiresCooking: false }], staff, currentStaff: manager } satisfies Fixtures });
  await page.locator(".management-product").first().click();
  await expect(page.getByLabel("調理の有無")).toHaveValue("false");
  await page.getByRole("button", { name: "売り切れにする", exact: true }).click();
  await expect(page.getByText(/を売り切れにしました/)).toBeVisible();
  const sent = await page.evaluate(() => (window as unknown as { __posts: { body: { requiresCooking?: boolean } }[] }).__posts);
  expect(sent.at(-1)?.body.requiresCooking).toBe(false);
});

for (const kitchenStatus of ["ready", "queued"] as const) {
  test(`注文確定後の案内（${kitchenStatus}）`, async ({ mount, page }) => {
    await mount(<Shell title="セルフ注文" subtitle="" customerFacing manual="kiosk" fill><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products: [{ ...products[0], requiresCooking: kitchenStatus !== "ready" }], registerState: openState, waitMinutes: 12, responses: { "/api/orders": { id: "drink", callNumber: "A-01", kitchenStatus, printing: false } } } satisfies Fixtures });
    await page.locator(".product-card").first().click();
    await page.getByRole("button", { name: "注文内容を確認する" }).click();
    await page.getByRole("button", { name: "注文を確定する" }).click();
    await expect(page.getByText("A-01", { exact: true })).toBeVisible();
    if (kitchenStatus === "ready") {
      await expect(page.getByText(/レジへお越しください/)).toBeVisible();
      await expect(page.locator(".wait-estimate")).toHaveCount(0);
    } else {
      await expect(page.getByText(/番号を覚えて、お呼出しまでお待ちください/)).toBeVisible();
      await expect(page.locator(".wait-estimate")).toContainText("12分");
    }
  });
}
