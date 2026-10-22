import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { RegisterManager } from "../src/components/register";
import type { Fixtures } from "./mocks/fixtures";
import { events, manager, openState, orders, session, staff } from "./data";

/** 金種の入力は、どの幅・どのタブでも金額が枠からはみ出さない（隣の列の数字とつながって見えないように）。 */
test("金種の入力：金額が枠からはみ出さない", async ({ mount, page }) => {
  const done = orders.map(o => ({ ...o, fulfillmentStatus: "completed" as const, paymentStatus: "paid" as const }));
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: openState, session, events, orders: done } satisfies Fixtures });
  for (const tab of ["点検", "精算"]) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await page.getByRole("textbox", { name: /10,000/ }).first().fill("999");
    const overflow = await page.locator(".denom-cell").evaluateAll(cells => cells.map(cell => {
      const box = cell.getBoundingClientRect(), amount = cell.querySelector(".denom-amount")!.getBoundingClientRect();
      return amount.right - box.right;
    }));
    expect(Math.max(...overflow), `${tab}：金額が枠の右端を越えない`).toBeLessThanOrEqual(0);
  }
});
