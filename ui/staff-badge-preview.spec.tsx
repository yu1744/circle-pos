import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import { StaffManager } from "../src/components/staff";
import type { Fixtures } from "./mocks/fixtures";
import { manager, staff } from "./data";

const printerOk = { printers: [{ id: "default", lastSeenAt: Date.now() + 3_600_000, waiting: 0 }], devices: { printer: true } } satisfies Partial<Fixtures>;
const mountStaff = (mount: (jsx: React.JSX.Element, options: { hooksConfig: Fixtures }) => Promise<unknown>) =>
  mount(<Shell tabbed fill title="担当者管理" subtitle="担当者の登録・無効化" manual="staff"><StaffManager/></Shell>, { hooksConfig: { path: "/staff", staff, currentStaff: manager, store: { name: "そらカフェ" }, ...printerOk } satisfies Fixtures });

/** 担当者カードは山折りの名札。登録するときも発行するときも、表（店名・名前）と裏（QR）の見本を見られる。 */
test("担当者の登録：入力した名前と店名で、名札の表と裏の見本を出す", async ({ mount, page }) => {
  await mountStaff(mount);
  const preview = page.getByRole("figure", { name: "担当者カードの見本" });
  await expect(preview.getByLabel("表")).toContainText("そらカフェ");
  await expect(preview.getByLabel("表")).toContainText("（名前）");
  await page.locator(".management-form").getByLabel("名前").fill("山田 花子");
  await expect(preview.getByLabel("表")).toContainText("山田 花子");
  await expect(preview.getByLabel("裏")).toContainText("QR リーダー");
  await preview.scrollIntoViewIfNeeded();
  // 見本が増えても、登録のボタンは画面の中に見える（スマートフォン幅は画面全体を送って確かめる）。
  const submit = page.getByRole("button", { name: "登録してカードを印刷" });
  if (test.info().project.name === "phone") await submit.scrollIntoViewIfNeeded();
  await expect(submit).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: `test-results/staff-badge-preview/${test.info().project.name}-register.png` });
  // カードを印刷しないときは見本も出さない。
  await page.getByRole("checkbox", { name: /担当者カード/ }).uncheck();
  await expect(preview).toHaveCount(0);
});

test("カードの発行：確認の画面に、その担当者の名札の見本を出す", async ({ mount, page }) => {
  await mountStaff(mount);
  await page.getByRole("button", { name: /カード(再)?発行/ }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("figure", { name: "担当者カードの見本" }).getByLabel("表")).toContainText(staff[0].name);
  await page.screenshot({ path: `test-results/staff-badge-preview/${test.info().project.name}-issue.png` });
});
