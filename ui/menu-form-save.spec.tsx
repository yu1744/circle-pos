import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { MenuManager } from "../src/components/menu-manager";
import type { Fixtures } from "./mocks/fixtures";
import { manager, products, staff } from "./data";

/**
 * メニュー管理の編集フォームは、入力欄が増えて画面の高さに収まらなくても「商品を保存」が切れずに見え、押せる。
 * 収まらない分はフォームの中だけで縦にスクロールする。
 */
test("商品の編集で、保存のボタンが画面の中に見えて押せる", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="メニュー管理" subtitle="商品・価格・販売状態" manual="menu"><MenuManager/></Shell>, { hooksConfig: { path: "/menu", products, staff, currentStaff: manager } satisfies Fixtures });
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  const save = page.getByRole("button", { name: "商品を保存" });
  // スマートフォン幅は画面全体を縦にスクロールする作りなので、ボタンまで送ってから確かめる。
  if (test.info().project.name === "phone") await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport({ ratio: 1 });
  const form = page.locator(".management-panel form.management-form");
  const box = (await form.boundingBox())!, button = (await save.boundingBox())!;
  expect(button.y + button.height, "フォームの枠の中に収まる").toBeLessThanOrEqual(box.y + box.height + 1);
  // フォームの下の方の欄（商品画像）まで、フォームの中のスクロールでたどり着ける。
  await page.getByRole("button", { name: "画像を選ぶ" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "画像を選ぶ" })).toBeInViewport();
  await expect(save).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: `test-results/menu-form-save/${test.info().project.name}.png` });
});
