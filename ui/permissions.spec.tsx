import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { PermissionsManager } from "../src/components/permissions";
import { CouponManager } from "../src/components/coupons";
import { PERMISSIONS, DEFAULT_PERMISSIONS } from "../src/lib/permissions/domain";
import type { Fixtures } from "./mocks/fixtures";
import { clerk, manager, staff } from "./data";

const posts = (page: Page) => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts ?? []);
const screen = <Shell tabbed fill title="権限" subtitle="責任者だけの操作の切り替え" manual="permissions"><PermissionsManager/></Shell>;
const printer = { printers: [{ id: "default", lastSeenAt: Date.now() + 3_600_000, waiting: 0 }], devices: { printer: true } };

test("権限：責任者が操作ごとに切り替え、変える内容を確かめてから全部の値をそろえて保存する", async ({ mount, page }) => {
  await mount(screen, { hooksConfig: { path: "/permissions", staff, currentStaff: manager, responses: { "/api/settings/permissions": { ok: true } } } satisfies Fixtures });
  await expect(page.getByRole("radiogroup")).toHaveCount(PERMISSIONS.length);
  await expect(page.getByText("いつも責任者だけの操作")).toBeVisible();
  await expect(page.getByRole("button", { name: "変更はありません" })).toBeDisabled();
  const refund = page.getByRole("radiogroup", { name: "会計の取消（現金返金）" });
  await expect(refund.getByRole("radio", { name: "責任者だけ" })).toHaveAttribute("aria-checked", "true");
  await refund.getByRole("radio", { name: "担当者ならだれでも" }).click();
  await page.screenshot({ path: "test-results/permissions-edit.png" });
  await page.getByRole("button", { name: "1件の変更を保存" }).click();
  await expect(page.getByRole("dialog")).toContainText("会計の取消（現金返金）：責任者だけ → 担当者ならだれでも");
  await page.getByRole("button", { name: "保存する" }).click();
  await expect.poll(async () => (await posts(page)).find(p => p.path === "/api/settings/permissions")?.body).toEqual({ staffToken: manager.token, permissions: { ...DEFAULT_PERMISSIONS, orderRefund: "staff" } });
});

test("権限：責任者でない担当者は見るだけで、変えられない", async ({ mount, page }) => {
  await mount(screen, { hooksConfig: { path: "/permissions", staff, currentStaff: clerk } satisfies Fixtures });
  await expect(page.getByText("権限は責任者だけが変えられます。")).toBeVisible();
  await expect(page.getByRole("radio", { name: "担当者ならだれでも" }).first()).toBeDisabled();
});

test("権限で「担当者ならだれでも」にした操作は、責任者でない担当者も画面から行える", async ({ mount, page }) => {
  const base = { path: "/coupons", staff, currentStaff: clerk, ...printer, responses: { "/api/coupons": { coupons: [] } } } satisfies Fixtures;
  const issue = page.getByRole("button", { name: /発行して印刷/ });
  const component = await mount(<Shell tabbed fill title="クーポン" subtitle="クーポンの発行・使用状況" manual="coupons"><CouponManager/></Shell>, { hooksConfig: base });
  await expect(page.getByText("クーポンの発行は責任者だけができます。")).toBeVisible();
  await page.getByLabel("割引額（円）").fill("100");
  await expect(issue).toBeDisabled();
  await component.unmount();
  await mount(<Shell tabbed fill title="クーポン" subtitle="クーポンの発行・使用状況" manual="coupons"><CouponManager/></Shell>, { hooksConfig: { ...base, permissions: { couponIssue: "staff" } } satisfies Fixtures });
  await expect(page.getByText("クーポンの発行は責任者だけができます。")).toHaveCount(0);
  await page.getByLabel("割引額（円）").fill("100");
  await expect(issue).toBeEnabled();
});
