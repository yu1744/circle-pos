import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { Kiosk } from "../src/components/kiosk";
import { StoreManager } from "../src/components/store-manager";
import type { Fixtures } from "./mocks/fixtures";
import { manager, openState, products, staff } from "./data";

/** 外税の店舗：商品は税抜で登録し、お客様の画面では税込（総額表示）を大きく、税抜を小さく添える。合計は消費税を足した額。 */
test("外税：セルフ注文の商品カードは税込を大きく、税抜を小さく出し、合計に消費税を足す", async ({ mount, page }) => {
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState, store: { taxMode: "exclusive" } } satisfies Fixtures });
  // 焼きそば 税抜¥400・軽減税率8% → 税込¥432。
  const card = page.getByRole("button", { name: /焼きそば/ }).first();
  await expect(card).toContainText("￥432");
  await expect(card).toContainText("（税抜 ￥400）");
  await card.click();
  await card.click();
  await expect(page.getByText("￥864").first()).toBeVisible();
  await page.screenshot({ path: `test-results/tax-mode/${test.info().project.name}-kiosk.png` });
});

test("内税（今まで）：商品カードは登録した価格のままで、税抜の添え書きは出さない", async ({ mount, page }) => {
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState } satisfies Fixtures });
  const card = page.getByRole("button", { name: /焼きそば/ }).first();
  await expect(card).toContainText("￥400");
  await expect(card).not.toContainText("税抜");
});

test("店舗情報で内税・外税を選び、切り替えるときは登録済みの価格の扱いが変わることを知らせる", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="店舗情報" subtitle="レシートに印字する店舗の情報とロゴ" manual="store"><StoreManager/></Shell>, { hooksConfig: { path: "/store", staff, currentStaff: manager, store: { name: "そらカフェ" } } satisfies Fixtures });
  const select = page.getByLabel("消費税の表示（価格の登録）");
  await expect(select).toHaveValue("inclusive");
  await select.selectOption("exclusive");
  await expect(page.getByText(/登録済みの価格はそのまま税抜の価格として扱われます/)).toBeVisible();
  await page.getByRole("button", { name: "店舗の情報を保存" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts?.find(p => p.path === "/api/settings/store")?.body.taxMode)).toBe("exclusive");
});
