import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { StoreManager } from "../src/components/store-manager";
import type { Fixtures } from "./mocks/fixtures";
import { manager, staff } from "./data";

const posts = (page: Page) => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts ?? []);
const store = { name: "そらカフェ", seller: "〇〇高校 3年A組", address: ["〒000-0000 東京都架空区見本町1-2-3"], url: "", tel: "", registrationNumber: "" };

/** Powered by の枠の中（SoLaLabs のロゴの下）に入れる自由な文。Powered by を印字しないときは入れられない。 */
test("Powered by のメッセージを入れると、見本では SoLaLabs のロゴの下に出て、保存で送る", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="店舗情報" subtitle="レシートに印字する店舗の情報とロゴ" manual="store"><StoreManager/></Shell>, { hooksConfig: { path: "/store", staff, currentStaff: manager, store } satisfies Fixtures });
  const panel = page.locator(".store-panel"), powered = page.locator(".receipt-preview-powered");
  const message = panel.getByLabel(/Powered by のメッセージ/);
  await message.fill("システム開発のご依頼は\n想空Labsへ");
  await expect(powered.locator(".receipt-preview-powered-message")).toHaveText("システム開発のご依頼は\n想空Labsへ");
  // ロゴの下、SoLaLabs の住所の上。
  const order = await powered.evaluate(el => [...el.children].map(c => c.className || c.textContent));
  expect(order.indexOf("receipt-preview-powered-message")).toBe(order.indexOf("receipt-preview-powered-logo") + 1);
  await page.locator(".receipt-preview").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/powered-by-message/${test.info().project.name}.png` });
  // Powered by を印字しないときは、メッセージも入れられない。
  await panel.getByRole("checkbox", { name: /Powered by SoLaLabs/ }).uncheck();
  await expect(message).toBeDisabled();
  await panel.getByRole("checkbox", { name: /Powered by SoLaLabs/ }).check();
  await panel.getByRole("button", { name: "店舗の情報を保存" }).click();
  await expect.poll(async () => (await posts(page)).find(p => p.path === "/api/settings/store")?.body).toMatchObject({ poweredBy: true, poweredByMessage: "システム開発のご依頼は\n想空Labsへ" });
});
