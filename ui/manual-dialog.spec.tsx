import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { PermissionsManager } from "../src/components/permissions";
import { StaffManager } from "../src/components/staff";
import Home from "../src/app/page";
import type { Fixtures } from "./mocks/fixtures";
import { manager, staff } from "./data";
import { MANUAL_IMAGES, MANUALS } from "../src/lib/manual";

const printerOk = { printers: [{ id: "default", lastSeenAt: Date.now() + 3_600_000, waiting: 0 }], devices: { printer: true } } satisfies Partial<Fixtures>;

test("使い方から顧客画面18種類のスクリーンショットを確認できる", async ({ mount, page }) => {
  await page.route("**/manual/*.jpg", route => route.fulfill({ path: `public${new URL(route.request().url()).pathname}` }));
  await mount(<Home/>, { hooksConfig: { role: "cashier" } satisfies Fixtures });
  await page.getByRole("button", { name: "使い方", exact: true }).click();
  const dialog = page.locator("dialog.manual-modal");
  let count = 0;
  for (const key of ["kiosk", "customerDisplay", "monitor"] as const) {
    await dialog.getByRole("navigation").getByRole("button", { name: MANUALS[key].title, exact: true }).click();
    for (const heading of Object.keys(MANUAL_IMAGES[key]!)) {
      const image = dialog.getByRole("img", { name: `${MANUALS[key].title}：${heading}の画面`, exact: true });
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      count++;
    }
  }
  expect(count).toBe(18);
});

/** 使い方は、別のページ（/manual）へ移らずにモーダルの中で完結する。左の目次でほかの画面の使い方も読める。 */
test("使い方：大きなモーダルで開き、目次でほかの画面に切り替えられる。/manual へのリンクは出さない", async ({ mount, page }) => {
  // 画面テストのサーバーは public を配信しないので、作った画像をそのまま返す。
  await page.route("**/manual/*.jpg", route => route.fulfill({ path: `public${new URL(route.request().url()).pathname}` }));
  await mount(<Home/>, { hooksConfig: { role: "cashier" } satisfies Fixtures });
  await expect(page.locator('a[href="/manual"]')).toHaveCount(0);
  await expect(page.getByText("操作手順を確認できます")).toHaveCount(0);
  await page.getByRole("button", { name: "使い方" }).click();
  // 見出しは読んでいる画面で変わるので、モーダルそのもので探す。
  const dialog = page.locator("dialog.manual-modal");
  await expect(dialog.getByRole("heading", { name: "使い方：1日の流れ" })).toBeVisible();
  // 画面の8割以上の大きさで開く。
  const box = (await dialog.boundingBox())!, viewport = page.viewportSize()!;
  expect(box.width).toBeGreaterThan(viewport.width * 0.8);
  expect(box.height).toBeGreaterThan(viewport.height * 0.8);
  const toc = dialog.getByRole("navigation", { name: "ほかの画面の使い方" });
  await toc.getByRole("button", { name: "店舗情報" }).click();
  await expect(dialog.getByRole("heading", { name: "使い方：店舗情報" })).toBeVisible();
  await expect(dialog.getByRole("img", { name: /店舗情報：店舗の情報の画面/ })).toBeVisible();
  await expect(dialog.locator('a[href="/manual"]')).toHaveCount(0);
  await page.screenshot({ path: `test-results/manual-dialog/${test.info().project.name}-store.png` });
});

/** 画面の中の ⓘ を押すと、その操作の使い方を、該当する節から開く。 */
test("画面の ⓘ：その節の使い方から開く", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="担当者管理" subtitle="担当者の登録・無効化" manual="staff"><StaffManager/></Shell>, { hooksConfig: { path: "/staff", staff, currentStaff: manager, ...printerOk } satisfies Fixtures });
  await page.getByRole("button", { name: "使い方：登録" }).click();
  const dialog = page.getByRole("dialog", { name: /使い方：担当者管理/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "登録", exact: true })).toBeInViewport();
  await page.screenshot({ path: `test-results/manual-dialog/${test.info().project.name}-info.png` });
});

/** 中が収まる画面では、フォームの上でもマウスのホイールで画面を送れる（フォームでスクロールが止まらない）。 */
test("権限：フォームの上でホイールを回すと、画面が下まで送れる", async ({ mount, page }) => {
  test.skip(test.info().project.name === "phone", "タッチで送る幅");
  await mount(<Shell tabbed fill title="権限" subtitle="責任者だけの操作の切り替え" manual="permissions"><PermissionsManager/></Shell>, { hooksConfig: { path: "/permissions", staff, currentStaff: manager } satisfies Fixtures });
  const form = page.locator("form.management-panel");
  const box = (await form.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, Math.min(box.y + 200, page.viewportSize()!.height - 50));
  await page.mouse.wheel(0, 3000);
  await expect(page.getByRole("button", { name: /変更/ }).last()).toBeInViewport();
});
