import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { DeviceSettingsManager } from "../src/components/devices";
import { ReceiptIssuer } from "../src/components/receipts";
import type { Fixtures } from "./mocks/fixtures";
import { clerk, manager, orders, staff } from "./data";

/** 店舗の情報（settings/store）：機器設定で責任者が入れ、レシート・領収書の発行者に使う。 */
const posts = (page: Page) => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts ?? []);
const store = { name: "サンプル店", address: ["〒000-0000 東京都架空区見本町1-2-3", "見本ビル2F"], url: "https://example.com", tel: "03-0000-0000", registrationNumber: "" };

test("機器設定：責任者は店舗の情報を入れて保存でき、間違った登録番号では保存できない", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="機器設定" subtitle="レシートプリンタ・QRリーダー" manual="devices"><DeviceSettingsManager/></Shell>, { hooksConfig: { path: "/devices", staff, currentStaff: manager, store } satisfies Fixtures });
  const panel = page.locator(".store-panel");
  await expect(panel.getByLabel("店名")).toHaveValue("サンプル店");
  await expect(panel.getByLabel(/住所（2行目/)).toHaveValue("見本ビル2F");
  const save = panel.getByRole("button", { name: "店舗の情報を保存" });
  await expect(save).toBeDisabled();
  await panel.getByLabel(/登録番号/).fill("T123");
  await expect(panel.getByText("登録番号は T と13桁の数字です。")).toBeVisible();
  await expect(save).toBeDisabled();
  await panel.getByLabel(/登録番号/).fill("t1234567890123");
  await expect(panel.getByLabel(/登録番号/)).toHaveValue("T1234567890123");
  await page.screenshot({ path: "test-results/store-settings.png", fullPage: true });
  await save.click();
  await expect(panel.getByRole("status")).toHaveText(/店舗の情報を保存しました/);
  expect((await posts(page)).find(p => p.path === "/api/settings/store")?.body).toMatchObject({ name: "サンプル店", address: [...store.address, ""], registrationNumber: "T1234567890123", staffToken: manager.token });
});

test("機器設定：責任者でなければ店舗の情報は変えられない", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="機器設定" subtitle="レシートプリンタ・QRリーダー" manual="devices"><DeviceSettingsManager/></Shell>, { hooksConfig: { path: "/devices", staff, currentStaff: clerk, store } satisfies Fixtures });
  const panel = page.locator(".store-panel");
  await expect(panel.getByLabel("店名")).toBeDisabled();
  await expect(panel.getByRole("button", { name: "店舗の情報を保存" })).toBeDisabled();
});

test("領収書：発行者に店舗の情報（店名・住所・電話）を出し、未設定なら警告する", async ({ mount, page }) => {
  const paid = orders.filter(o => o.paymentStatus === "paid");
  const issuer = await mount(<Shell tabbed fill title="領収書" subtitle="領収書の発行・再発行" manual="receipts"><ReceiptIssuer/></Shell>, { hooksConfig: { path: "/receipts", staff, currentStaff: clerk, store, responses: { "/api/orders/history": { orders: paid, truncated: false } } } satisfies Fixtures });
  await page.getByRole("radio", { name: "金額を入力" }).click();
  const paper = page.locator(".receipt-paper .receipt-issuer");
  for (const text of ["サンプル店", "〒000-0000 東京都架空区見本町1-2-3", "見本ビル2F", "TEL 03-0000-0000"]) await expect(paper).toContainText(text);
  await expect(paper).not.toContainText("登録番号");
  await expect(page.getByText(/店舗名が未設定です/)).toHaveCount(0);
  await issuer.unmount();
  await mount(<Shell tabbed fill title="領収書" subtitle="領収書の発行・再発行" manual="receipts"><ReceiptIssuer/></Shell>, { hooksConfig: { path: "/receipts", staff, currentStaff: clerk, responses: { "/api/orders/history": { orders: paid, truncated: false } } } satisfies Fixtures });
  await page.getByRole("radio", { name: "金額を入力" }).click();
  await expect(page.getByText(/店舗名が未設定です/)).toBeVisible();
});
