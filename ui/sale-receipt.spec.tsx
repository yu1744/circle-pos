import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { Cashier } from "../src/components/cashier";
import type { Fixtures } from "./mocks/fixtures";
import { clerk, openState, orders, staff } from "./data";

/** 受付・会計：領収書だけでなく、レシート（お買上げ明細）も出せる。現金のときはお預かりを送って、レシートにお釣りを出す。 */
const posts = (page: Page) => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts ?? []);
const target = orders.find(o => o.paymentStatus === "paid" && o.fulfillmentStatus === "pending")!;
const digits = String(Number(target.callNumber.replace(/\D/g, "")));
const mountCashier = (mount: (jsx: React.JSX.Element, options: { hooksConfig: Fixtures }) => Promise<unknown>, fixtures: Partial<Fixtures>) =>
  mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState, ...fixtures } });

test("レシートプリンタが使えるときは、ボタン1回でレシートを印刷する", async ({ mount, page }) => {
  await mountCashier(mount, { printers: [{ id: "default", lastSeenAt: Date.now() + 3_600_000 }], devices: { printer: true } });
  await page.getByLabel("呼出番号で検索").fill(digits);
  const button = page.locator(".order-detail-panel").getByRole("button", { name: /^レシート/ });
  await expect(button).toBeVisible();
  await page.screenshot({ path: "test-results/sale-receipt-buttons.png" });
  await button.click();
  await expect(page.getByRole("status").filter({ hasText: "レシートをレシートプリンタに送りました。" })).toBeVisible();
  expect((await posts(page)).find(p => p.path === `/api/orders/${target.id}/sale-receipt`)?.body).toEqual({ staffToken: clerk.token, print: true });
});

test("レシートプリンタが使えないときは、画面にレシートを出して端末の印刷で出す", async ({ mount, page }) => {
  await mountCashier(mount, { printers: [] });
  await page.getByLabel("呼出番号で検索").fill(digits);
  await page.locator(".order-detail-panel").getByRole("button", { name: /^レシート/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".receipt-paper h3")).toHaveText("レシート");
  await expect(dialog.locator(".receipt-paper")).toContainText(target.items[0].name);
  await expect(dialog.locator(".receipt-paper")).not.toContainText("様");
  await page.evaluate(() => { window.print = () => undefined; });
  await dialog.getByRole("button", { name: "印刷" }).click();
  await expect.poll(async () => (await posts(page)).find(p => p.path === `/api/orders/${target.id}/sale-receipt`)?.body).toEqual({ staffToken: clerk.token, print: false });
});

test("現金会計：お預かりを入れたら、その額も送る（レシートのお釣りに使う）", async ({ mount, page }) => {
  const unpaid = orders.find(o => o.paymentStatus === "unpaid" && o.fulfillmentStatus === "pending")!;
  await mountCashier(mount, {});
  await page.getByLabel("呼出番号で検索").fill(String(Number(unpaid.callNumber.replace(/\D/g, ""))));
  await page.getByRole("button", { name: "現金でお会計" }).click();
  await page.getByRole("dialog").getByRole("textbox").first().fill(String(unpaid.totalAmount + 1000));
  await page.getByRole("dialog").getByRole("button", { name: /会計/ }).last().click();
  await expect.poll(async () => (await posts(page)).find(p => p.path === `/api/orders/${unpaid.id}/cash-payment`)?.body).toEqual({ staffToken: clerk.token, received: unpaid.totalAmount + 1000 });
});
