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
  expect((await card.boundingBox())!.height, "商品数が少なくてもカードを縦に引き伸ばさない").toBeLessThanOrEqual(401);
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

for (const [width, height] of [[390, 844], [844, 390], [1180, 820]]) {
  test(`タッチ用オプションは選択中と追加後の価格がわかる ${width}x${height}`, async ({ mount, page }) => {
    await page.setViewportSize({ width, height });
    const product = { ...products[0], price: 400, salePrice: null, options: [{ id: "large", name: "大盛り", price: 100 }, { id: "plain", name: "青のりなし", price: 0 }] };
    await mount(<Shell title="セルフ注文" subtitle="" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products: [product], registerState: openState } satisfies Fixtures });
    await page.locator(".product-card").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: /大盛り/ }).check();
    await expect(dialog.getByRole("radio", { name: /大盛り/ })).toBeChecked();
    await expect(dialog.getByText("￥500", { exact: true })).toBeVisible();
    const radio = dialog.getByRole("radio", { name: /大盛り/ });
    expect((await radio.boundingBox())!.height).toBeGreaterThanOrEqual(70);
    await expect(dialog.getByRole("button", { name: "この内容で追加" })).toBeInViewport();
    await dialog.getByRole("button", { name: "この内容で追加" }).click();
    await expect(page.locator(".cart-lines")).toContainText("大盛り");
    await expect(page.locator(".cart-total")).toContainText("500");
    await page.screenshot({ path: test.info().outputPath("options-added.png") });
  });
}
