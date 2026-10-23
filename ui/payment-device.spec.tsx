import { test, expect } from "@playwright/experimental-ct-react";
import Home from "../src/app/page";
import { PaymentTerminal } from "../src/components/payment-terminal";
import type { Fixtures } from "./mocks/fixtures";

for (const device of ["pc", "iphone", "ipad-desktop", "android", "windows-touch"] as const) {
  test(`決済待機の端末制限（${device}）`, async ({ mount, page }) => {
    await page.evaluate(device => {
      Object.defineProperty(navigator, "userAgent", { configurable: true, value: device === "iphone" ? "iPhone" : device === "android" ? "Android" : device === "ipad-desktop" ? "Macintosh" : "Windows" });
      Object.defineProperty(navigator, "platform", { configurable: true, value: device === "ipad-desktop" ? "MacIntel" : "Win32" });
      Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: device === "pc" ? 0 : 5 });
    }, device);
    const supported = device !== "pc" && device !== "windows-touch";
    const menu = await mount(<Home/>, { hooksConfig: { role: "cashier" } satisfies Fixtures });
    const card = page.locator(".terminal-card").filter({ has: page.getByRole("heading", { name: "決済待機", exact: true }) });
    if (supported) {
      await expect(card).toHaveAttribute("href", "/pay");
    } else {
      await expect(card).toHaveAttribute("aria-disabled", "true");
      await expect(page.locator('a[href="/pay"]')).toHaveCount(0);
    }
    await menu.unmount();
    await mount(<PaymentTerminal/>, { hooksConfig: { role: "cashier" } satisfies Fixtures });
    await expect(page.getByRole("heading", { name: supported ? "決済待機中" : "スマートフォン・タブレットで開いてください" })).toBeVisible();
  });
}
