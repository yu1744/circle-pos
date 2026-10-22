import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { ReceiptIssuer } from "../src/components/receipts";
import type { Fixtures } from "./mocks/fixtures";
import { clerk, orders, staff } from "./data";

/** 領収書の画面：注文から／金額を入力して発行。宛名は空けて手書きにでき、縦と横型を選べる。 */
const posts = (page: Page) => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts ?? []);
const paid = orders.filter(o => o.paymentStatus === "paid");
const history = { orders, truncated: false };
const printerOk = { printers: [{ id: "default", lastSeenAt: Date.now() + 3_600_000 }], devices: { printer: true } };
const mountIssuer = (mount: (jsx: React.JSX.Element, options: { hooksConfig: Fixtures }) => Promise<unknown>, fixtures: Fixtures = {}) =>
  mount(<Shell tabbed fill title="領収書" subtitle="領収書の発行・再発行" manual="receipts"><ReceiptIssuer/></Shell>, { hooksConfig: { path: "/receipts", staff, currentStaff: clerk, ...fixtures, responses: { "/api/orders/history": history, "/api/receipts": { reference: "M-abcd1234", issuedAt: Date.now() }, ...fixtures.responses } } });

test("注文から：今日の注文を出し、呼出番号が1件に決まると領収書を開く。宛名は空けたまま（上様にしない）", async ({ mount, page }) => {
  await mountIssuer(mount);
  const target = paid[0];
  const digits = String(Number(target.callNumber.replace(/\D/g, "")));
  await expect(page.locator(".past-order-row").first()).toBeVisible();
  await expect(page.locator(".past-order-row").filter({ hasText: "未会計" }).first()).toBeDisabled();
  await page.getByLabel("呼出番号", { exact: true }).fill(digits);
  await expect(page.getByRole("heading", { name: new RegExp(`${target.callNumber} の領収書`) })).toBeVisible();
  await expect(page.locator(".receipt-paper")).not.toContainText("上様");
  await expect(page.getByLabel("宛名")).toHaveAttribute("placeholder", /空欄なら宛名を空けて印刷/);
  await page.screenshot({ path: "test-results/receipts-order.png" });
  await page.getByRole("radio", { name: "横型" }).click();
  await expect(page.locator(".receipt-landscape")).toBeVisible();
  await page.screenshot({ path: "test-results/receipts-order-landscape.png" });
});

test("金額を入力：税率ごとの金額から内消費税を出し、レシートプリンタで印刷する。売上に入らないことを伝える", async ({ mount, page }) => {
  await mountIssuer(mount, printerOk);
  await page.getByRole("radio", { name: "金額を入力" }).click();
  await expect(page.getByText("売上には入りません")).toBeVisible();
  await page.getByLabel("10%対象の金額").fill("1100");
  await page.getByLabel("8%対象の金額").fill("1080");
  await page.getByPlaceholder("空欄なら「お品代として」").fill("イベント参加費として");
  await page.getByRole("radio", { name: "現金", exact: true }).click();
  const paper = page.locator(".receipt-paper");
  await expect(paper).toContainText("10%対象");
  await expect(paper).toContainText("内消費税 ￥100");
  await expect(paper).toContainText("内消費税 ￥80");
  await expect(paper).toContainText("￥2,180");
  await page.screenshot({ path: "test-results/receipts-manual.png" });
  await page.getByRole("button", { name: "￥2,180の領収書をレシートプリンタで印刷" }).click();
  await expect(page.getByRole("status").filter({ hasText: "M-abcd1234" })).toBeVisible();
  expect((await posts(page)).find(p => p.path === "/api/receipts")?.body).toMatchObject({ to: "", note: "イベント参加費として", amount10: 1100, amount8: 1080, method: "cash", print: true });
});

test("横型：税抜5万円以上なら収入印紙の枠を出し、レシートプリンタに横型で送る", async ({ mount, page }) => {
  await mountIssuer(mount, printerOk);
  await page.getByRole("radio", { name: "金額を入力" }).click();
  await page.getByRole("radio", { name: "横型" }).click();
  await page.getByLabel("10%対象の金額").fill("54000");
  await expect(page.getByLabel("収入印紙を貼る枠")).toHaveCount(0);
  await page.getByLabel("10%対象の金額").fill("55000");
  await expect(page.getByLabel("収入印紙を貼る枠")).toBeVisible();
  await page.screenshot({ path: "test-results/receipts-landscape.png" });
  await page.getByRole("button", { name: "￥55,000の領収書をレシートプリンタで印刷" }).click();
  expect((await posts(page)).find(p => p.path === "/api/receipts")?.body).toMatchObject({ amount10: 55000, print: true, layout: "landscape" });
});
