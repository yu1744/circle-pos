import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { Cashier } from "../src/components/cashier";
import { PaymentTerminal } from "../src/components/payment-terminal";
import type { Fixtures } from "./mocks/fixtures";
import { clerk, openState, orders, staff } from "./data";

const relay = (changes: object = {}) => ({ id: "relay1", orderId: "o2", callNumber: "A-02", amount: 400, items: [{ name: "焼きそば", quantity: 1 }], status: "waiting" as const, createdAt: Date.now(), staffName: "佐藤", ...changes });

test("決済待機：スマホからも依頼を取り消せる（PC で別の注文に切り替えたときなど）", async ({ mount, page }) => {
  await page.evaluate(() => Object.defineProperty(navigator, "userAgent", { configurable: true, value: "iPhone" }));
  await mount(<Shell manual="cashier" title="決済待機" subtitle="PCから送られたSquare決済" fill><PaymentTerminal/></Shell>, { hooksConfig: { role: "cashier", relays: [relay()], responses: { "/api/payment-relays/relay1/cancel": { ok: true, status: "cancelled" } } } satisfies Fixtures });
  const cancel = page.getByRole("button", { name: "この依頼を取り消す" });
  await expect(cancel).toBeVisible();
  await cancel.click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
test("受付・会計：別の注文に切り替えて戻っても、送った依頼を出して取り消せる。5分を過ぎた依頼は出さない", async ({ mount, page }) => {
  test.skip(test.info().project.name === "phone", "スマートフォン幅は Square POS アプリを直接開く端末として扱う");
  // A-02 には待機中の依頼、A-01 には5分を過ぎた依頼がある。
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState,
    relays: [relay(), relay({ id: "old", orderId: "o1", callNumber: "A-01", createdAt: Date.now() - 6 * 60_000 })] } satisfies Fixtures });
  // iPad の幅では注文を開くと一覧が隠れるので、次の注文を開く前に一覧に戻る。
  const open = async (callNumber: string) => {
    const back = page.getByRole("button", { name: "一覧に戻る" });
    if (await back.isVisible()) await back.click();
    await page.getByRole("button", { name: new RegExp(callNumber) }).first().click();
  };
  await open("A-02");
  await expect(page.getByText("スマホの決済待機画面に送りました")).toBeVisible();
  await open("A-01");
  await expect(page.getByText("スマホの決済待機画面に送りました"), "5分を過ぎた依頼は出さない").toHaveCount(0);
  await expect(page.getByRole("button", { name: "Squareで決済（スマホへ送る）" })).toBeVisible();
  await open("A-02");
  await expect(page.getByText("スマホの決済待機画面に送りました"), "戻ってきても出る").toBeVisible();
  await expect(page.getByRole("button", { name: "取り消す" })).toBeEnabled();
});
