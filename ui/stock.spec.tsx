import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { MenuManager } from "../src/components/menu-manager";
import type { Fixtures } from "./mocks/fixtures";
import { manager, products, staff } from "./data";

/** メニュー管理の「残数（在庫）」：入荷で足す・数え直して入れる・制限なしにする。 */
const posts = (page: Page) => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts ?? []);
const mountMenu = (mount: (jsx: React.JSX.Element, options: { hooksConfig: Fixtures }) => Promise<unknown>, list = products) =>
  mount(<Shell tabbed fill title="メニュー管理" subtitle="商品・価格・販売状態" manual="menu"><MenuManager/></Shell>, { hooksConfig: { path: "/menu", products: list, staff, currentStaff: manager } });

test("残数のある商品：今の残数を出し、ボタン1回で足し引きでき、入荷数を足せる", async ({ mount, page }) => {
  const list = products.map(p => p.id === "p0" ? { ...p, stock: 3 } : p);
  await mountMenu(mount, list);
  await page.getByRole("radio", { name: "残数（在庫）" }).click();
  await expect(page.getByRole("button", { name: "商品を追加" })).toHaveCount(0);
  await page.locator(".management-product").filter({ hasText: products[0].name }).click();
  await expect(page.locator(".stock-now")).toContainText("3");
  await expect(page.locator(".stock-now")).toHaveClass(/low/);
  await page.screenshot({ path: "test-results/stock-editor.png" });
  await page.getByRole("button", { name: "+10" }).click();
  await expect(page.getByRole("status").filter({ hasText: /10足しました/ })).toBeVisible();
  await page.getByLabel("入荷した数").fill("20");
  await page.getByRole("button", { name: "足す", exact: true }).click();
  await page.getByLabel("残数", { exact: true }).fill("0");
  await page.getByRole("button", { name: "この数にする" }).click();
  await page.getByRole("button", { name: "残数の制限をなくす" }).click();
  expect((await posts(page)).filter(p => p.path === "/api/products/p0/stock").map(p => p.body.change)).toEqual([
    { mode: "add", amount: 10 }, { mode: "add", amount: 20 }, { mode: "set", amount: 0 }, { mode: "unlimited" },
  ]);
});

test("残数の制限がない商品：足し引きのボタンは出さず、残数を入れるところから始める", async ({ mount, page }) => {
  await mountMenu(mount);
  await page.getByRole("radio", { name: "残数（在庫）" }).click();
  await expect(page.getByText("残数を変える商品を選択してください。")).toBeVisible();
  await page.locator(".management-product").filter({ hasText: products[0].name }).click();
  await expect(page.locator(".stock-now")).toContainText("残数の制限なし");
  await expect(page.getByRole("button", { name: "+1", exact: true })).toHaveCount(0);
  await page.getByLabel("残数", { exact: true }).fill("30");
  await page.getByRole("button", { name: "残数を入れる" }).click();
  expect((await posts(page)).at(-1)?.body.change).toEqual({ mode: "set", amount: 30 });
});
