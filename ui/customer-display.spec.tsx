import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { Cashier } from "../src/components/cashier";
import { CustomerDisplay } from "../src/components/customer-display";
import type { Fixtures } from "./mocks/fixtures";
import type { CustomerDisplayState } from "../src/lib/customer-display/domain";
import { clerk, openState, orders, staff } from "./data";

const names = ["焼きそば", "たこ焼き（8個）", "フランクフルト", "チョコバナナ", "ラムネ", "かき氷 いちご", "からあげ", "ポテト", "わたあめ", "お茶", "ジュース", "綿菓子"];
type Showing = Extract<CustomerDisplayState, { phase: "order" | "paid" }>;
const showing = (count: number, changes: Partial<Showing> = {}): Showing => {
  const items = names.slice(0, count).map((name, i) => ({ name, quantity: 1 + (i % 3), amount: (300 + i * 50) * (1 + (i % 3)) }));
  const subtotal = items.reduce((sum, i) => sum + i.amount, 0);
  return { phase: "order", callNumber: "A-12", items, subtotal, discount: 0, total: subtotal, received: null, change: null, updatedAt: Date.now(), ...changes };
};
const mountDisplay = (mount: (component: React.JSX.Element, options?: { hooksConfig: Fixtures }) => Promise<unknown>, fixtures: Fixtures) =>
  mount(<Shell manual="customerDisplay" title="お会計" subtitle="お客様表示" monitor fill><CustomerDisplay/></Shell>, { hooksConfig: { role: "cashier", ...fixtures } });
/** 画面そのものも、表示の枠もスクロールしない（はみ出さない）。 */
async function expectNoScroll(page: Page) {
  const overflow = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".page-body, [data-screen]")].some(el => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1));
  expect(overflow).toBe(false);
}

for (const [label, size] of [["横向きのスマホ", { width: 844, height: 390 }], ["タブレット", { width: 1180, height: 820 }]] as const) {
  test(`お客様表示：合計を大きく出し、品目が多くてもスクロールしない（${label}）`, async ({ mount, page }) => {
    await page.setViewportSize(size);
    await mountDisplay(mount, { customerDisplay: showing(12, { discount: 200, total: showing(12).total - 200, received: 20000, change: 20000 - (showing(12).total - 200) }) });
    const total = page.getByTestId("customer-total");
    await expect(total).toHaveText(`￥${(showing(12).total - 200).toLocaleString("ja-JP")}`);
    await expect(page.getByText("A-12")).toBeVisible();
    await expect(page.getByText("お預かり")).toBeVisible();
    await expect(page.getByText("割引")).toBeVisible();
    // 合計は品目の文字よりずっと大きい。
    const [totalSize, itemSize] = await Promise.all([total.evaluate(el => parseFloat(getComputedStyle(el).fontSize)), page.getByText("焼きそば").evaluate(el => parseFloat(getComputedStyle(el).fontSize))]);
    expect(totalSize).toBeGreaterThan(itemSize * 2);
    if (size.height < 500) await expect(page.getByText(/ほか \d+ 品/), "入りきらない品目はまとめる").toBeVisible();
    await expectNoScroll(page);
    await page.screenshot({ path: `test-results/customer-display-${size.width}.png` });
  });
}

test("お客様表示：何も選んでいないときは店名と「いらっしゃいませ」、会計が済むと「ありがとうございました」のあと戻る", async ({ mount, page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.clock.install();
  await mountDisplay(mount, { customerDisplay: { phase: "idle", updatedAt: Date.now() }, store: { name: "KRC 4A 屋台" } });
  await expect(page.getByText("いらっしゃいませ")).toBeVisible();
  await expect(page.getByText("KRC 4A 屋台")).toBeVisible();
  await expectNoScroll(page);
  const paid = { ...showing(2), phase: "paid" as const, received: 2000, change: 2000 - showing(2).total, updatedAt: await page.evaluate(() => Date.now()) };
  await page.evaluate(state => (window as unknown as { __updateFixtures: (p: object) => void }).__updateFixtures({ customerDisplay: state }), paid);
  await expect(page.getByText("ありがとうございました")).toBeVisible();
  await expect(page.getByText(`￥${paid.change.toLocaleString("ja-JP")}`)).toBeVisible();
  await page.clock.runFor(9_000);
  await expect(page.getByText("いらっしゃいませ")).toBeVisible();
});

test("受付・会計：選んだ注文と、現金のお預かり・お釣りをお客様表示へ送り、一覧に戻ると「いらっしゃいませ」に戻す", async ({ mount, page }) => {
  const unpaid = orders.find(o => o.paymentStatus === "unpaid" && o.fulfillmentStatus === "pending")!;
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  const view = () => page.evaluate(() => (window as unknown as { __customerView?: Record<string, unknown> }).__customerView);
  await page.getByLabel("呼出番号で検索").fill(String(Number(unpaid.callNumber.replace(/\D/g, ""))));
  await expect.poll(view).toMatchObject({ phase: "order", callNumber: unpaid.callNumber, total: unpaid.totalAmount, received: null });
  // 注文IDや担当者は送らない。
  expect(JSON.stringify(await view())).not.toContain(unpaid.id);
  await page.getByRole("button", { name: "現金でお会計" }).click();
  await page.getByRole("dialog").getByRole("textbox").first().fill(String(unpaid.totalAmount + 1000));
  await expect.poll(view).toMatchObject({ received: unpaid.totalAmount + 1000, change: 1000 });
  await page.getByRole("dialog").getByRole("button", { name: "やめる" }).click();
  await expect.poll(view, "ダイアログを閉じたらお預かりは消す").toMatchObject({ received: null });
  // PC の幅では「一覧に戻る」は隠れている（一覧と明細を並べる）ので、押したときの動きを直接起こす。
  await page.getByRole("button", { name: "一覧に戻る", includeHidden: true }).dispatchEvent("click");
  await expect.poll(view).toEqual({ phase: "idle" });
});
