import { test, expect } from "@playwright/experimental-ct-react";
import { Kiosk } from "../src/components/kiosk";
import { products, openState } from "./data";
import type { Fixtures } from "./mocks/fixtures";
import { LotteryWin } from "../src/components/lottery-win";
import { Shell } from "../src/components/ui";
test("当選の演出と番号札・当選券の2枚を案内する", async ({ mount, page }) => {
  await mount(<Shell fill customerFacing title="注文完了" subtitle=""><LotteryWin label="ラムネ1点無料" printing failed={false}/></Shell>);
  const win = page.getByRole("status", { name: "抽選当選のお知らせ" });
  await expect(win.getByRole("heading", { name: "おめでとうございます！" })).toBeVisible();
  await expect(win).toContainText("当選！ ラムネ1点無料");
  await expect(win).toContainText("2枚ともお取りください");
  await expect(win).toContainText("番号札"); await expect(win).toContainText("当選券");
  await expect(win).toContainText("最後の1枚が出るまで");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("lottery-celebration.png"), fullPage: true });
});
test("購入時発券もある場合は実際の合計枚数にし、動きを減らす設定に従う", async ({ mount, page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mount(<LotteryWin label="100円引き" extraCoupons={2} printing={false} failed={false}/>);
  const win = page.getByRole("status", { name: "抽選当選のお知らせ" });
  await expect(win).toContainText("4枚ともお取りください");
  await expect(win).toContainText("次回用クーポン");
  const animated = await win.evaluate(element => [element, ...element.querySelectorAll("*")].some(node => getComputedStyle(node).animationName !== "none"));
  expect(animated).toBe(false);
});
test("印刷失敗時はスタッフへの案内を表示する", async ({ mount, page }) => {
  await mount(<LotteryWin label="ラムネ1点無料" printing={false} failed/>);
  await expect(page.getByRole("status")).toContainText("スタッフにお声がけください");
  await expect(page.getByRole("status")).not.toContainText("印刷しています");
});

test("実際の注文完了画面で2枚の案内が最初の表示範囲に入る", async ({ mount, page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mount(<Shell fill customerFacing title="セルフ注文" subtitle=""><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products: [products[0]], registerState: openState, responses: { "/api/orders": { id: "win1", callNumber: "A-01", printing: true, printJobId: "ticket", couponCount: 0, lottery: { code: "CPN-AAAA-BBBB-CCCC", label: "ラムネ1点無料", printJobId: "win" } }, "/api/printer/jobs": { status: "done" } } } satisfies Fixtures });
  await page.locator(".product-card").first().click();
  await page.getByRole("button", { name: "注文内容を確認する" }).click();
  await page.getByRole("button", { name: "注文を確定する" }).click();
  const count = page.getByText("合計", { exact: false }).filter({ hasText: "2枚ともお取りください" }).last();
  await expect(count).toBeVisible();
  const box = await count.boundingBox();
  expect(box!.y + box!.height).toBeLessThan(page.viewportSize()!.height);
  await page.screenshot({ path: test.info().outputPath("order-win.png"), fullPage: true });
});
