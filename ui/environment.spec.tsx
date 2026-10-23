import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { PickupMonitor } from "../src/components/monitor";
import type { Fixtures } from "./mocks/fixtures";

for (const environment of ["dev", "live"] as const) {
  for (const screen of ["staff", "kiosk", "monitor"] as const) {
    test(`環境ラベルと配置（${environment}・${screen}）`, async ({ mount, page }) => {
      await mount(<Shell title="環境の表示" subtitle="" manual={screen === "staff" ? "cashier" : screen} monitor={screen === "monitor"} customerFacing={screen === "kiosk"} fill>
        {screen === "monitor" ? <PickupMonitor/> : <p>画面内容</p>}
      </Shell>, { hooksConfig: { role: screen === "staff" ? "cashier" : screen, store: { environment } } satisfies Fixtures });
      const badge = page.getByLabel("開発環境", { exact: true });
      if (environment === "dev") {
        await expect(badge).toBeVisible();
        await expect(badge).toHaveText("DEV・開発環境");
        await expect(page.locator(screen === "monitor" ? ".monitor-toolbar" : ".topbar").getByLabel("開発環境")).toBeVisible();
      } else {
        await expect(badge).toHaveCount(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      const clippedControls = await page.locator(".environment-badge, .topbar button, .topbar a, .monitor-toolbar button").evaluateAll(elements => elements.some(element => {
        const rect = element.getBoundingClientRect();
        return rect.left < 0 || rect.right > innerWidth || rect.top < 0 || rect.bottom > innerHeight;
      }));
      expect(clippedControls, "環境ラベルと上部の操作ボタンが画面内に収まる").toBe(false);
      await page.screenshot({ path: test.info().outputPath(`environment-${environment}.png`) });
    });
  }
}
