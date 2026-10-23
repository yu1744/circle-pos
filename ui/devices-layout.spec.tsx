import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { DeviceSettingsManager } from "../src/components/devices";
import type { Fixtures } from "./mocks/fixtures";
import { manager, staff } from "./data";

/** 機器設定：枠の高さ・項目名の折り返しがそろっていること（未接続・直近のエラーありの長い表示でも崩れない）。 */
test("機器設定：3つの枠の高さがそろい、プリンタの項目名は折り返さない", async ({ mount, page }, testInfo) => {
  const now = Date.now();
  await mount(<Shell tabbed fill title="機器設定" subtitle="レシートプリンタ・QRリーダー" manual="devices"><DeviceSettingsManager/></Shell>, { hooksConfig: { path: "/devices", staff, currentStaff: manager, printers: [{ id: "default", lastSeenAt: now - 3_600_000, waiting: 0, lastError: "EX_TIMEOUT", lastErrorAt: now - 86_400_000 }] } satisfies Fixtures });
  await expect(page.getByText(/状態：未接続/)).toBeVisible();
  const panels = page.locator(".device-panel");
  const boxes = await panels.evaluateAll(list => list.map(el => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), height: Math.round(r.height) }; }));
  // 横に並んでいる枠どうしは、上端と高さが同じ。
  const rows = new Map<number, number[]>();
  for (const box of boxes) rows.set(box.top, [...(rows.get(box.top) ?? []), box.height]);
  for (const heights of rows.values()) expect(new Set(heights).size, JSON.stringify(boxes)).toBe(1);
  for (const label of ["最終問い合わせ", "印刷待ち", "直近のエラー"]) {
    const dt = page.locator(".device-info dt", { hasText: label });
    const { height, lineHeight } = await dt.evaluate(el => ({ height: el.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(el).lineHeight) || 20 }));
    expect(height, label).toBeLessThan(lineHeight * 1.5);
  }
  await page.screenshot({ path: `test-results/devices-layout-${testInfo.project.name}.png` });
});
