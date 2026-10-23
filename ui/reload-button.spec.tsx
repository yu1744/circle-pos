import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { PickupMonitor } from "../src/components/monitor";
import type { Fixtures } from "./mocks/fixtures";

test("ヘッダーの更新は確認後に同じ画面を再読み込みし、端末の保存内容を残す", async ({ mount, page }) => {
  await mount(<Shell title="スタッフ画面" subtitle="" manual="cashier"><p>画面内容</p></Shell>, { hooksConfig: { role: "cashier" } satisfies Fixtures });
  await page.evaluate(() => localStorage.setItem("reload-test", "keep"));
  await page.getByRole("button", { name: "アプリを更新", exact: true }).click();
  await page.getByRole("button", { name: "やめる", exact: true }).click();
  await expect(page.getByText("画面内容", { exact: true })).toBeVisible();
  const url = page.url();
  await page.route(url, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: "<h1>更新完了</h1>" }));
  await page.getByRole("button", { name: "アプリを更新", exact: true }).click();
  await page.getByRole("button", { name: "更新する", exact: true }).click();
  await expect(page.getByRole("heading", { name: "更新完了" })).toBeVisible();
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => localStorage.getItem("reload-test"))).toBe("keep");
});

for (const screen of ["kiosk", "customerDisplay", "monitor"] as const) {
  test(`お客様画面は従業員認証のあとだけ更新できる（${screen}）`, async ({ mount, page }) => {
    await mount(<Shell title="お客様画面" subtitle="" customerFacing monitor={screen === "monitor"}>
      {screen === "monitor" ? <PickupMonitor/> : <p>画面内容</p>}
    </Shell>, { hooksConfig: { role: screen === "customerDisplay" ? "cashier" : screen, responses: { "/api/staff/verify": { staffName: "相澤" } } } satisfies Fixtures });
    await expect(page.getByRole("button", { name: "アプリを更新", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "従業員", exact: true }).click();
    await expect(page.getByRole("button", { name: "アプリを更新", exact: true })).toHaveCount(0);
    await page.getByRole("textbox", { name: "ID", exact: true }).fill("0001");
    await page.getByRole("textbox", { name: "パス", exact: true }).fill("2580");
    await page.getByRole("button", { name: "確かめる", exact: true }).click();
    await page.getByRole("button", { name: "アプリを更新", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "アプリを更新しますか？" })).toBeVisible();
  });
}
