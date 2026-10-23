import { test, expect } from "@playwright/experimental-ct-react";
import { Kiosk } from "../src/components/kiosk";
import { Shell } from "../src/components/ui";
import { openState, products } from "./data";
import type { Fixtures } from "./mocks/fixtures";

test("写真と高額商品を含むカードで価格・操作が収まり、数量を変更できる", async ({ mount, page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const menu = [
    { ...products[0], name: "NOBUYA DEBUG", price: 47400, imageUrl: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='128'%3E%3Crect width='200' height='128' fill='%23edf4f6'/%3E%3C/svg%3E" },
    { ...products[1], name: "SQUARE_TEST_1", price: 1 },
  ];
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products: menu, registerState: openState } satisfies Fixtures });
  const card = page.locator(".product-card").first();
  await expect(card).toBeVisible();
  await card.click();
  await card.click();
  await expect(card.locator(".product-count")).toHaveText("選択中2点");
  await page.getByRole("button", { name: "NOBUYA DEBUGを1点減らす" }).click();
  await expect(card.locator(".product-count")).toHaveText("選択中1点");
  const layout = await card.evaluate(el => {
    const bounds = el.getBoundingClientRect();
    return [...el.querySelectorAll(".product-name, .product-price, .product-add, .product-price small")].every(child => {
      const rect = child.getBoundingClientRect();
      return rect.left >= bounds.left && rect.right <= bounds.right && rect.bottom <= bounds.bottom;
    }) && el.scrollHeight <= el.clientHeight + 1;
  });
  expect(layout, "商品名・価格・税込・追加ボタンがカード内に収まる").toBe(true);
  await page.screenshot({ path: test.info().outputPath("kiosk-mixed-products.png"), fullPage: true });
  await page.getByRole("button", { name: "注文内容を確認する" }).click();
  await expect(page.getByRole("heading", { name: "ご注文内容の確認" })).toBeVisible();
  await expect(page.locator(".cart-total")).toContainText("47,400");
});
