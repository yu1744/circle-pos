import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { Cashier } from "../src/components/cashier";
import { RegisterManager } from "../src/components/register";
import { StaffManager } from "../src/components/staff";
import type { Fixtures } from "./mocks/fixtures";
import { clerk, manager, openState, orders, staff } from "./data";

/** 担当者カード（QR）。会計の画面では読み取るだけで切り替え、担当者管理で発行・再発行する。 */
const BADGE = "KRCSTAFF-ABCDEFGHJKMNPQRSTUVWXYZ2";
/** QR リーダーと同じ速さで文字を送る。 */
async function scan(page: Page, text: string) {
  await page.evaluate(value => { for (const key of [...value, "Enter"]) window.dispatchEvent(new KeyboardEvent("keydown", { key, code: key === "Enter" ? "Enter" : "", bubbles: true, cancelable: true })); }, text);
}
// 通知の定期取得と分け、担当者操作で送信したリクエストだけを検証する。
const posts = (page: Page) => page.evaluate(() => ((window as unknown as { __posts?: { path: string; body: unknown }[] }).__posts ?? []).filter(post => post.path.startsWith("/api/staff/")));
const signedIn = { ...clerk, token: "c".repeat(64) };
/** 一覧はページ送りなので（スマホは1ページに1人）、その担当者の行が出るまで「次へ」を押す。 */
async function staffRow(page: Page, name: string) {
  const prev = page.getByRole("button", { name: "前のページ" });
  while (await prev.isEnabled()) await prev.click();
  const row = page.locator(".staff-row").filter({ hasText: name });
  for (let i = 0; i < 5 && !await row.count(); i++) await page.getByRole("button", { name: "次のページ" }).click();
  return row;
}
const printerOk = { printers: [{ id: "default", lastSeenAt: Date.now() + 3_600_000 }], devices: { printer: true } };

test("会計：担当者カードを読むと、IDとパスを入れずに切り替え、番号札の QR とは取り違えない", async ({ mount, page }) => {
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: manager, registerState: openState, responses: { "/api/staff/sign-in-badge": signedIn } } satisfies Fixtures });
  await scan(page, BADGE.toLowerCase());
  await expect(page.getByRole("status").filter({ hasText: "担当者カードで佐藤さんに切り替えました。" })).toBeVisible();
  const sent = await posts(page);
  expect(sent[0]).toEqual({ path: "/api/staff/sign-in-badge", body: { badge: BADGE } });
  expect(sent[1]).toEqual({ path: "/api/staff/sign-out", body: { staffToken: manager.token } });
  await expect(page.getByText(/番号札・呼出番号の QR ではありません/)).toHaveCount(0);
  await page.screenshot({ path: "test-results/staff-badge-cashier.png" });
});

test("会計：担当者が未設定のダイアログでもカードで切り替えられ、使えないカードはダイアログに理由を出す", async ({ mount, page }) => {
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: null, registerState: openState, responses: { "/api/staff/sign-in-badge": { __error: "この担当者カードは使えません（再発行された古いカードか、削除された担当者のカードです）。" } } } satisfies Fixtures });
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("担当者カード（QR）を QR リーダーで読み取っても切り替えられます。")).toBeVisible();
  await scan(page, BADGE);
  await expect(dialog.getByRole("alert")).toHaveText(/この担当者カードは使えません/);
  await page.screenshot({ path: "test-results/staff-badge-locked.png" });
});

test("会計：QR リーダーをオフにしているときはカードを読まない。会計以外の画面（レジ点検・精算）でも読まない", async ({ mount, page }) => {
  const cashier = await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: manager, registerState: openState, devices: { qrReader: false } } satisfies Fixtures });
  await scan(page, BADGE);
  await page.waitForTimeout(300);
  expect(await posts(page)).toEqual([]);
  await expect(page.getByRole("dialog").getByText(/担当者カード/)).toHaveCount(0);
  await cashier.unmount();
  await mount(<Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: openState } satisfies Fixtures });
  await scan(page, BADGE);
  await page.waitForTimeout(300);
  expect((await posts(page)).filter(p => p.path.includes("badge"))).toEqual([]);
});

test("担当者管理：登録と同時にカードを印刷でき、一覧から発行・再発行できる（再発行は古いカードが使えなくなると伝える）", async ({ mount, page }) => {
  const list = staff.map(s => s.id === "s1" ? { ...s, badgeIssuedAt: Date.parse("2026-10-20T10:00:00+09:00") } : s);
  await mount(<Shell tabbed fill title="担当者管理" subtitle="担当者の登録・無効化" manual="staff"><StaffManager/></Shell>, { hooksConfig: { path: "/staff", staff: list, currentStaff: manager, ...printerOk } satisfies Fixtures });
  const form = page.locator("form.management-form");
  await expect(form.getByLabel(/担当者カード（QR）を印刷する/)).toBeChecked();
  await expect(form.getByRole("button", { name: "登録してカードを印刷" })).toBeVisible();
  await page.screenshot({ path: "test-results/staff-badge-manager.png" });
  await expect((await staffRow(page, "佐藤")).getByText(/カード未発行/)).toBeVisible();
  const owner = await staffRow(page, "相澤");
  await expect(owner.getByText(/カード発行 2026\/10\/20/)).toBeVisible();
  await owner.getByRole("button", { name: "カード再発行" }).click();
  await expect(page.getByRole("dialog")).toContainText("再発行すると、今までのカードは使えなくなります。");
  await page.screenshot({ path: "test-results/staff-badge-reissue.png" });
  await page.getByRole("button", { name: "再発行して印刷" }).click();
  await expect(page.getByRole("status").filter({ hasText: "「相澤」の担当者カードを再発行しました。" })).toBeVisible();
  await (await staffRow(page, "佐藤")).getByRole("button", { name: "カード発行" }).click();
  await page.getByRole("button", { name: "発行して印刷" }).click();
  expect((await posts(page)).map(p => p.path)).toEqual(["/api/staff/s1/badge", "/api/staff/s2/badge"]);
  await expect((await staffRow(page, "鈴木")).getByRole("button", { name: "カード発行" })).toBeDisabled();
});

test("担当者管理：新しい担当者を登録すると、続けてその担当者のカードを印刷する", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="担当者管理" subtitle="担当者の登録・無効化" manual="staff"><StaffManager/></Shell>, { hooksConfig: { path: "/staff", staff, currentStaff: manager, ...printerOk } satisfies Fixtures });
  const form = page.locator("form.management-form");
  await form.getByPlaceholder("例：山田").fill("田中");
  await form.getByLabel("新しい担当者のID", { exact: true }).fill("0004");
  await form.getByLabel("新しい担当者のパス", { exact: true }).fill("2580");
  await form.getByRole("button", { name: "登録してカードを印刷" }).click();
  await expect(page.getByRole("status").filter({ hasText: "「田中」の担当者カードを発行しました。" })).toBeVisible();
  const sent = (await posts(page)).map(p => p.path);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toBe(`${sent[0]}/badge`);
});

test("担当者管理：プリンタが使えない・責任者でないときは、カードを発行できない理由を出す", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="担当者管理" subtitle="担当者の登録・無効化" manual="staff"><StaffManager/></Shell>, { hooksConfig: { path: "/staff", staff, currentStaff: manager, printers: [], devices: { printer: true } } satisfies Fixtures });
  const form = page.locator("form.management-form");
  await expect(form.getByLabel(/担当者カード（QR）を印刷する/)).toBeDisabled();
  await expect(form.getByText(/レシートプリンタが使えないため、担当者カードを印刷できません/)).toBeVisible();
  await expect(form.getByRole("button", { name: "登録する" })).toBeVisible();
  await expect(page.locator(".staff-row").first().getByRole("button", { name: /カード/ })).toBeDisabled();
});
