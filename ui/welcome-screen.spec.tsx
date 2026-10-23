import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { CustomerDisplay } from "../src/components/customer-display";
import { Kiosk } from "../src/components/kiosk";
import { openState, products } from "./data";
import type { Fixtures } from "./mocks/fixtures";

for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1180, 820], [1920, 1080]]) {
  for (const mode of ["kiosk", "customer"] as const) {
    test(`待機画面 ${mode} ${width}x${height}`, async ({ mount, page }) => {
      await page.setViewportSize({ width, height });
      const store = { name: "んまあーいスモア" };
      if (mode === "kiosk") {
        await page.clock.install();
        await mount(<Shell title="セルフ注文" subtitle="" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", store, products, registerState: openState, waitMinutes: 12 } satisfies Fixtures });
        await page.clock.fastForward(61_000); await page.clock.resume();
      } else {
        await mount(<Shell title="お会計" subtitle="" monitor fill><CustomerDisplay/></Shell>, { hooksConfig: { role: "cashier", store, customerDisplay: { phase: "idle", updatedAt: Date.now() } } satisfies Fixtures });
      }
      const scene = page.getByTestId("welcome-screen");
      await expect(scene).toBeVisible();
      await expect(scene.getByText(store.name, { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "従業員", exact: true })).toBeVisible();
      const clipped = await scene.evaluate(element => {
        const outer = element.getBoundingClientRect();
        return [...element.querySelectorAll("h2, p, button")].some(child => {
          const r = child.getBoundingClientRect();
          return r.width > 0 && (r.left < outer.left - 1 || r.right > outer.right + 1 || r.top < outer.top - 1 || r.bottom > outer.bottom + 1);
        }) || element.scrollHeight > element.clientHeight + 1;
      });
      expect(clipped, "待機画面の文字とボタンが枠内に収まる").toBe(false);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      await page.screenshot({ path: test.info().outputPath("welcome.png") });
      if (mode === "kiosk") {
        await scene.getByRole("button", { name: "タッチして注文をはじめる" }).click();
        await expect(page.locator(".product-grid")).toBeVisible();
      }
    });
  }
}
