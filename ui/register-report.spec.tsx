import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { RegisterManager } from "../src/components/register";
import type { Fixtures } from "./mocks/fixtures";
import { closedState, manager, orders, session, staff } from "./data";
import { summarizeSession } from "../src/lib/register/domain";

/** 精算レポート：一般的な精算レポートにならい、営業日・精算番号と売上の内訳（税率別・支払方法別・商品別）を出す。 */
test("精算履歴から開いた精算レポートに、営業日・精算番号・売上の内訳を小見出しで分けて出す", async ({ mount, page }) => {
  const paid = orders.filter(o => o.paymentStatus === "paid" || o.paymentStatus === "refunded");
  const summary = summarizeSession(paid, orders.filter(o => o.paymentStatus === "refunded"), session.openedAt);
  const closed = { ...session, status: "closed" as const, closedAt: session.openedAt + 8 * 3_600_000, counted: 104500, expected: 104600, difference: -100, carryOver: 30000, deposit: 74500, closedStaffName: "相澤", closeNumber: 12, summary };
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: closedState, history: [closed] } satisfies Fixtures });
  await page.getByRole("tab", { name: "精算履歴" }).click();
  await page.locator(".register-rows .register-row").first().click();
  const report = page.getByRole("dialog");
  await expect(report.getByRole("row", { name: /精算番号 No\.0012/ })).toBeVisible();
  for (const heading of ["売上", "税率別", "支払方法別", "現金", "Square", "商品別"]) await expect(report.locator(".report-section th", { hasText: new RegExp(`^${heading}$`) })).toHaveCount(1);
  await expect(report.getByRole("row", { name: new RegExp(`純売上（税込） ￥${summary.net.toLocaleString("ja-JP")}`) })).toBeVisible();
  await page.screenshot({ path: "test-results/register-report-summary.png" });
});
