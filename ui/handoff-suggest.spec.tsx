import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { Cashier } from "../src/components/cashier";
import type { Fixtures } from "./mocks/fixtures";
import type { Order } from "../src/types/order";
import { clerk, openState, orders, staff } from "./data";

/** 会計が済んだら、受け渡しを忘れないよう、そのまま受け渡しの確認を出す（調理中なら出さない）。 */
const update = (page: Page, value: Order[]) => page.evaluate(list => (window as unknown as { __updateFixtures: (patch: { orders: Order[] }) => void }).__updateFixtures({ orders: list }), value);
const mountWith = (mount: (jsx: React.JSX.Element, options: { hooksConfig: Fixtures }) => Promise<unknown>, list: Order[]) =>
  mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders: list, staff, currentStaff: clerk, registerState: openState } });

test("調理完了の注文の会計が済むと、受け渡しの確認を出し、「あとで渡す」で閉じられる", async ({ mount, page }) => {
  const target = orders.find(o => o.paymentStatus === "unpaid" && o.kitchenStatus === "ready" && o.fulfillmentStatus === "pending")!;
  await mountWith(mount, orders);
  await page.getByLabel("呼出番号で検索").fill(String(Number(target.callNumber.replace(/\D/g, ""))));
  await expect(page.getByRole("button", { name: "現金でお会計" })).toBeVisible();
  await update(page, orders.map(o => o.id === target.id ? { ...o, paymentStatus: "paid", paymentMethod: "cash", paidAt: Date.now() } : o));
  const dialog = page.getByRole("dialog", { name: "お会計が済みました。商品をお渡ししますか？" });
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: "test-results/handoff-suggest.png" });
  await dialog.getByRole("button", { name: "あとで渡す" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: /商品を手渡し・注文完了/ })).toBeEnabled();
});

test("調理中の注文は、会計が済んでも受け渡しの確認を出さない", async ({ mount, page }) => {
  const target = orders.find(o => o.paymentStatus === "unpaid" && o.kitchenStatus === "queued" && o.fulfillmentStatus === "pending")!;
  await mountWith(mount, orders);
  await page.getByLabel("呼出番号で検索").fill(String(Number(target.callNumber.replace(/\D/g, ""))));
  await expect(page.getByRole("button", { name: "現金でお会計" })).toBeVisible();
  await update(page, orders.map(o => o.id === target.id ? { ...o, paymentStatus: "paid", paymentMethod: "cash", paidAt: Date.now() } : o));
  await expect(page.getByText("会計済みです。調理完了後に受け渡しできます。")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
