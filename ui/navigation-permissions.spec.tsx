import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { CouponManager } from "../src/components/coupons";
import { CASHIER_GROUPS, CASHIER_SCREENS, screensOf } from "../src/lib/screens";
import type { Fixtures } from "./mocks/fixtures";
import { manager, staff } from "./data";

const phone = () => test.info().project.name === "phone";

/** 受付・会計のタブ：機能のまとまり → その中の画面の2段。以前の1段のタブより高くならず、どの幅でも横にはみ出さない。 */
test("タブは機能のまとまりと、今のまとまりの画面だけを出す", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="クーポン" subtitle="クーポンの発行・使用状況" manual="coupons"><CouponManager/></Shell>, { hooksConfig: { path: "/coupons", staff, currentStaff: manager, responses: { "/api/coupons": { coupons: [] } } } satisfies Fixtures });
  const nav = page.getByRole("navigation", { name: "受付・会計の画面" });
  // 今のまとまり（商品・販促）の画面だけが並ぶ。
  const screens = nav.getByRole("list", { name: "商品・販促の画面" });
  await expect(screens.getByRole("link")).toHaveText(screensOf("products").map(s => s.label));
  await expect(screens.getByRole("link", { name: "クーポン" })).toHaveAttribute("aria-current", "page");
  if (phone()) {
    // スマートフォン幅では、まとまりは選択欄。選ぶとそのまとまりの最初の画面へ移る。
    const select = nav.getByRole("combobox", { name: "機能" });
    await expect(select).toHaveValue("products");
    await expect(select.locator("option")).toHaveText(CASHIER_GROUPS.map(g => g.label));
    await select.selectOption({ label: "設定" });
    expect(await page.evaluate(() => (window as unknown as { __navigated?: string[] }).__navigated)).toEqual([screensOf("settings")[0].href]);
  } else {
    const groups = nav.getByRole("list", { name: "機能" });
    await expect(groups.getByRole("link")).toHaveText(CASHIER_GROUPS.map(g => g.label));
    await expect(groups.locator('[aria-current="true"]')).toHaveText("商品・販促");
    // まとまりを押すと、そのまとまりの最初の画面を開く。
    for (const g of CASHIER_GROUPS) await expect(groups.getByRole("link", { name: g.label })).toHaveAttribute("href", screensOf(g.key)[0].href);
    await expect(nav.getByRole("combobox")).toBeHidden();
  }
  // まとまりの順に並べると、画面の一覧（端末メニュー・マニュアルの順番）と同じになる。
  expect(CASHIER_GROUPS.flatMap(g => screensOf(g.key)).map(s => s.href)).toEqual(CASHIER_SCREENS.map(s => s.href));

  const layout = await page.evaluate(() => {
    const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const bar = rect(".section-nav"), tabs = rect('.section-nav nav ul[aria-label$="の画面"]'), staffBar = rect(".section-nav .staff-bar"), current = rect('.section-nav [aria-current="page"]');
    return { horizontal: document.documentElement.scrollWidth - window.innerWidth, bar: bar.height, tabs: tabs.height, staffBar: staffBar.height, staffRight: staffBar.right, staffTop: staffBar.top, tabsTop: tabs.top, barRight: bar.right, current: { left: current.left, right: current.right }, width: window.innerWidth };
  });
  expect(layout.horizontal, "横にはみ出さない").toBeLessThanOrEqual(0);
  // 2段のタブも以前の1段のタブと同じ48pxの1行。PC・iPad は担当者欄と同じ行（行の高さは以前どおり担当者欄で決まる）。
  expect(layout.tabs, "タブが高くならない").toBeLessThanOrEqual(48);
  if (!phone()) {
    expect(Math.abs(layout.staffTop + layout.staffBar / 2 - (layout.tabsTop + layout.tabs / 2)), "担当者欄と同じ行").toBeLessThan(8);
    expect(layout.bar, "行の高さは担当者欄の高さで決まる").toBeLessThanOrEqual(Math.max(layout.staffBar + 12, 48) + 14 + 1);
    expect(layout.staffRight, "担当者欄は右端").toBeGreaterThan(layout.barRight - 16);
  }
  expect(layout.current.left, "今の画面のタブが見える").toBeGreaterThanOrEqual(0);
  expect(layout.current.right).toBeLessThanOrEqual(layout.width);
  await page.screenshot({ path: `test-results/navigation/${test.info().project.name}-coupons.png` });
});
