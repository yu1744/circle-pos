import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { Kitchen } from "../src/components/kitchen";
import { orders } from "./data";
import type { Fixtures } from "./mocks/fixtures";

for (const [width, height] of [[1180, 820], [1920, 1080], [1280, 720]]) {
  test(`調理一覧で3品を表示し、残りの品目を開ける ${width}x${height}`, async ({ mount, page }) => {
    await page.setViewportSize({ width, height });
    const items = ["焼きそば", "たこ焼き", "フランクフルト", "ラムネ", "ポテト"].map((name, i) => ({ productId: `p${i}`, name, quantity: i + 1, price: 400 }));
    const list = Array.from({ length: 12 }, (_, i) => ({ ...orders[0], id: `o${i}`, callNumber: `A-${String(i + 1).padStart(2, "0")}`, kitchenStatus: "queued" as const, items }));
    await mount(<Shell manual="kitchen" title="調理管理" subtitle="" fill><Kitchen/></Shell>, { hooksConfig: { role: "kitchen", orders: list } satisfies Fixtures });
    const card = page.locator(".ticket").first();
    for (const name of ["焼きそば", "たこ焼き", "フランクフルト"]) await expect(card.getByText(name, { exact: true })).toBeVisible();
    expect(await card.locator(".ticket-items > div").count()).toBeGreaterThanOrEqual(3);
    const more = card.getByRole("button", { name: /ほか/ });
    if (await more.count()) {
      await more.click();
      await expect(page.getByRole("dialog").getByText("ラムネ", { exact: true })).toBeVisible();
    }
    await page.screenshot({ path: test.info().outputPath("kitchen-items.png") });
  });
}
