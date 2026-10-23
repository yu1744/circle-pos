import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { Cashier } from "../src/components/cashier";
import type { Fixtures } from "./mocks/fixtures";
import type { Order } from "../src/types/order";
import { clerk, openState, orders, staff } from "./data";

/** Square 連携の不具合で Square アプリから直接決済したとき、受付・会計で手動で会計済みにする。 */
const posts = (page: Page) => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts ?? []);
const base = orders.find(o => o.paymentStatus === "unpaid" && o.fulfillmentStatus === "pending")!;
const mountWith = (mount: (jsx: React.JSX.Element, options: { hooksConfig: Fixtures }) => Promise<unknown>, list: Order[]) =>
  mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders: list, staff, currentStaff: clerk, registerState: openState } });

for (const status of ["processing"] as const) {
  test(`${status === "processing" ? "決済結果の確認中" : "未会計"}：金額を確かめたことをチェックすると、手動で会計済みにできる`, async ({ mount, page }) => {
    await mountWith(mount, orders.map(o => o.id === base.id ? { ...o, paymentStatus: status, activeAttemptId: status === "processing" ? "a1" : null } : o));
    await page.getByLabel("呼出番号で検索").fill(String(Number(base.callNumber.replace(/\D/g, ""))));
    await page.getByText("Squareアプリで直接決済した場合（連携の不具合のとき）").click();
    const button = page.getByRole("button", { name: "手動で会計済みにする" });
    await expect(button).toBeDisabled();
    await page.getByLabel(/の決済が完了していることを確認しました/).check();
    await page.getByLabel(/メモ（任意/).fill("下4桁 1234");
    await page.screenshot({ path: "test-results/square-manual.png" });
    await button.click();
    await expect.poll(async () => (await posts(page)).find(p => p.path === `/api/orders/${base.id}/square-manual`)?.body).toEqual({ note: "下4桁 1234", staffToken: clerk.token });
  });
}

test("未会計の注文には、手動の確定を出さない（Square を開いて結果が戻らないときだけ使う）", async ({ mount, page }) => {
  await mountWith(mount, orders);
  await page.getByLabel("呼出番号で検索").fill(String(Number(base.callNumber.replace(/\D/g, ""))));
  await expect(page.getByRole("button", { name: "現金でお会計" })).toBeVisible();
  await expect(page.getByText("Squareアプリで直接決済した場合（連携の不具合のとき）")).toHaveCount(0);
});
