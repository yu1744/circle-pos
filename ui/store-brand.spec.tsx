import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { StoreManager } from "../src/components/store-manager";
import type { Fixtures } from "./mocks/fixtures";
import { manager, staff } from "./data";

const posts = (page: Page) => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts ?? []);
const store = { name: "そらカフェ", seller: "〇〇高校 3年A組", address: ["〒000-0000 東京都架空区見本町1-2-3"], url: "", tel: "", registrationNumber: "" };

/** 上部バーの左上に店名を出す。店名を入れていなければ何も出さない。 */
test("上部バーの左上に店名を出す", async ({ mount, page }) => {
  const component = await mount(<Shell tabbed fill title="店舗情報" subtitle="レシートに印字する店舗の情報とロゴ" manual="store"><StoreManager/></Shell>, { hooksConfig: { path: "/store", staff, currentStaff: manager, store } satisfies Fixtures });
  const topbar = page.locator("header.topbar");
  await expect(topbar).toContainText("そらカフェ");
  await expect(topbar).not.toContainText("〇〇高校");
  // 右の状態・ボタンより左にある。
  const brand = await topbar.getByText("そらカフェ").boundingBox(), right = await topbar.locator(".topbar-right").boundingBox();
  expect(brand!.x + brand!.width).toBeLessThanOrEqual(right!.x);
  await page.screenshot({ path: `test-results/store-brand/${test.info().project.name}-topbar.png` });
  await component.unmount();
  await mount(<Shell title="セルフ注文" subtitle="セルフ注文" fill customerFacing manual="kiosk"><p>本文</p></Shell>, { hooksConfig: { role: "kiosk" } satisfies Fixtures });
  await expect(page.locator("header.topbar")).not.toContainText("そらカフェ");
});

/** 店名（店舗の名前）と販売者名（団体・会社の名前）を分けて入れ、見本では店名の下に販売者名を出す。 */
test("店名と販売者名を分けて入れ、見本では店名の下に販売者名を出す", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="店舗情報" subtitle="レシートに印字する店舗の情報とロゴ" manual="store"><StoreManager/></Shell>, { hooksConfig: { path: "/store", staff, currentStaff: manager, store } satisfies Fixtures });
  const panel = page.locator(".store-panel"), issuer = page.locator(".receipt-preview-store");
  await expect(panel.getByLabel(/^店名/)).toHaveValue("そらカフェ");
  await expect(panel.getByLabel(/販売者名/)).toHaveValue("〇〇高校 3年A組");
  await expect(issuer.locator("b")).toHaveText("そらカフェ");
  await expect(issuer.locator("span").first()).toHaveText("〇〇高校 3年A組");
  await panel.getByLabel(/販売者名/).fill("株式会社サンプル");
  await expect(issuer).toContainText("株式会社サンプル");
  await panel.getByRole("button", { name: "店舗の情報を保存" }).click();
  await expect.poll(async () => (await posts(page)).find(p => p.path === "/api/settings/store")?.body).toMatchObject({ name: "そらカフェ", seller: "株式会社サンプル" });
});
