import { test, expect } from "@playwright/experimental-ct-react";
import { Kiosk } from "../src/components/kiosk";
import { Shell } from "../src/components/ui";
import { openState, products } from "./data";
import type { Fixtures } from "./mocks/fixtures";

test("番号札の印刷待ちは呼出番号を隠さずアニメーションを表示する", async ({ mount, page }) => {
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState, responses: {
    "/api/orders": { id: "o99", callNumber: "A-25", printing: true, printJobId: "job1" },
    "/api/printer/jobs": { status: "done" },
  } } satisfies Fixtures });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  await page.getByRole("button", { name: "注文内容を確認する" }).click();
  await page.getByRole("button", { name: "注文を確定する" }).click();
  const loading = page.locator('.order-done [role="status"]').filter({ hasText: "番号札を印刷しています…" });
  await expect(loading).toBeVisible();
  await expect(loading).not.toHaveCSS("position", "fixed");
  await expect(loading.locator('svg')).toBeVisible();
  await expect(page.locator(".receipt-number")).toHaveText("A-25");
  await expect(page.locator(".return-timer")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("print-wait.png") });
  await page.clock.runFor(2100);
  await expect(loading).toHaveCount(0);
  await expect(page.getByText("番号札をお取りになり、お呼出しまでお待ちください")).toBeVisible();
  await expect(page.locator(".return-timer")).toBeVisible();
});
