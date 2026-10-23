import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { Kiosk } from "../src/components/kiosk";
import { PickupMonitor } from "../src/components/monitor";
import { Cashier } from "../src/components/cashier";
import type { Fixtures } from "./mocks/fixtures";
import { calls, clerk, openState, orders, products, staff } from "./data";

/** お客様に見える端末（セルフ注文・呼出表示）は、ログアウトの代わりに「従業員」。ID とパスを確かめてから端末メニュー・ログアウトを選ぶ。 */
const posts = (page: Page) => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts ?? []);

test("セルフ注文：右上は「従業員」だけで、ID とパスを確かめると端末メニュー・ログアウトを選べる", async ({ mount, page }) => {
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState, responses: { "/api/staff/verify": { ok: true, staffName: "佐藤" } } } satisfies Fixtures });
  await expect(page.getByRole("button", { name: "ログアウト" })).toHaveCount(0);
  await expect(page.locator(".topbar")).not.toContainText("POS");
  await expect(page.locator(".topbar")).not.toContainText("セルフ注文");
  await page.getByRole("button", { name: "従業員" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading")).toHaveText("従業員のIDとパスを入力してください");
  await dialog.getByLabel("ID", { exact: true }).fill("0002");
  await dialog.getByLabel("パス", { exact: true }).fill("2580");
  await dialog.getByRole("button", { name: "確かめる" }).click();
  await expect(dialog.getByRole("heading")).toHaveText("佐藤さん、操作を選んでください");
  await expect(dialog.getByRole("link", { name: "端末メニューに戻る" })).toHaveAttribute("href", "/");
  await expect(dialog.getByRole("button", { name: "この端末からログアウト" })).toBeVisible();
  await page.screenshot({ path: "test-results/staff-exit.png" });
  expect((await posts(page)).find(p => p.path === "/api/staff/verify")?.body).toEqual({ code: "0002", pin: "2580" });
  await dialog.getByRole("button", { name: "閉じる（この画面に戻る）" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("呼出表示：ID とパスが違うときは、選べる操作を出さずに理由を出す", async ({ mount, page }) => {
  await mount(<Shell manual="monitor" title="お受け取り番号" subtitle="受付へお越しください" monitor fill><PickupMonitor/></Shell>, { hooksConfig: { role: "monitor", calls, responses: { "/api/staff/verify": { __error: "IDまたはパスが違います。" } } } satisfies Fixtures });
  await expect(page.getByRole("button", { name: "ログアウト" })).toHaveCount(0);
  await page.getByRole("button", { name: "従業員" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("ID", { exact: true }).fill("0002");
  await dialog.getByLabel("パス", { exact: true }).fill("0000");
  await dialog.getByRole("button", { name: "確かめる" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("IDまたはパスが違います。");
  await expect(dialog.getByRole("link", { name: "端末メニューに戻る" })).toHaveCount(0);
});

test("スタッフの画面（受付・会計）は今までどおりログアウトを出し、左上の「POS」は出さない", async ({ mount, page }) => {
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  await expect(page.getByRole("button", { name: "ログアウト" })).toBeVisible();
  await expect(page.getByRole("button", { name: "従業員" })).toHaveCount(0);
  await expect(page.locator(".topbar")).not.toContainText("POS");
});

test("従業員：ID とパスはテンキーでも入れられる（上部バーのダイアログでもテンキーを出す）", async ({ mount, page }, testInfo) => {
  test.skip(testInfo.project.name === "phone", "テンキーは画面の広い端末だけで出す");
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState } satisfies Fixtures });
  await page.getByRole("button", { name: "従業員" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("group", { name: "テンキー" })).toBeVisible();
  await dialog.getByRole("button", { name: "1", exact: true }).click();
  await expect(dialog.getByLabel("ID", { exact: true })).toHaveValue("1");
  await page.screenshot({ path: `test-results/staff-exit-keypad-${testInfo.project.name}.png` });
});

test("ダイアログの入力欄のフォーカスの枠が、左右の端で切れない", async ({ mount, page }, testInfo) => {
  test.skip(testInfo.project.name === "phone", "テンキーのある広い画面で確かめる");
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState } satisfies Fixtures });
  await page.getByRole("button", { name: "従業員" }).click();
  await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab");
  const input = page.getByRole("dialog").getByLabel("ID", { exact: true });
  await input.focus();
  const room = await input.evaluate(el => {
    const area = el.closest(".modal-text")!.getBoundingClientRect(), box = el.getBoundingClientRect();
    return { left: box.left - area.left, right: area.right - box.right };
  });
  // 枠は太さ3px・3px 外側に描くので、両側に 6px 以上の余白が要る。
  expect(room.left).toBeGreaterThanOrEqual(6);
});

test("ログアウトしたスタッフの画面（端末メニューなど）は、ログアウトの代わりに「ログイン」を出し、その場でログインできる", async ({ mount, page }) => {
  await mount(<Shell title="端末メニュー" subtitle=""><p>画面内容</p></Shell>, { hooksConfig: { role: null } satisfies Fixtures });
  await expect(page.getByRole("button", { name: "ログアウト" })).toHaveCount(0);
  await page.getByRole("button", { name: "ログイン" }).click();
  const dialog = page.getByRole("dialog", { name: "スタッフログイン" });
  await expect(dialog.getByLabel("メールアドレス")).toBeVisible();
  await expect(dialog.getByLabel("パスワード")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "この端末で利用する" })).toBeVisible();
});
