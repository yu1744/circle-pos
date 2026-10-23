import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { RegisterManager } from "../src/components/register";
import { Kiosk } from "../src/components/kiosk";
import type { Fixtures } from "./mocks/fixtures";
import { events, manager, openState, orders, products, session, staff } from "./data";

/**
 * 点検・精算は、過不足がなくても記録する内容を確かめてから送る（過不足があるときは、数え直しの確認とあわせて2回）。
 * セルフ注文で番号札を出せずに「番号を伝えて注文画面に戻る」を選んだときは、呼出番号を大きく見せてから戻る。
 */
const posts = (page: Page) => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts ?? []);
const register = <Shell tabbed fill title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算" manual="register"><RegisterManager/></Shell>;
const checked = { id: "e9", type: "check", amount: 81600, expected: 81600, difference: 0, createdAt: Date.now(), createdBy: "u", staffName: "相澤", denominations: {}, printed: true };
/** 理論在高（81,600円）ちょうどになる枚数。 */
async function countExact(page: Page) {
  for (const [name, pieces] of [["10,000", "8"], ["1,000", "1"], ["500", "1"], ["100", "1"]]) await page.getByRole("textbox", { name: new RegExp(`^.${name}の枚数$`) }).fill(pieces);
}

test("点検：過不足がなくても確認画面を出し、「これで確定する」で記録する", async ({ mount, page }) => {
  await mount(register, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: openState, session, events, orders, responses: { "/api/register/check": checked } } satisfies Fixtures });
  await page.getByRole("tab", { name: "点検", exact: true }).click();
  await countExact(page);
  await page.getByRole("button", { name: "点検を記録" }).click();
  const confirm = page.getByRole("dialog", { name: "この内容で点検を記録しますか？" });
  await expect(confirm).toBeVisible();
  await expect(page.getByRole("dialog", { name: /過不足があります/ })).toHaveCount(0);
  await expect(confirm.getByRole("definition")).toHaveText(["￥81,600", "￥81,600", "￥0"]);
  await page.screenshot({ path: "test-results/register-confirm-check.png" });
  // 「戻って直す」では送らず、入力した枚数も残す。
  await confirm.getByRole("button", { name: "戻って直す" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await posts(page)).filter(p => p.path === "/api/register/check")).toHaveLength(0);
  await expect(page.getByRole("textbox", { name: /^.10,000の枚数$/ })).toHaveValue("8");
  await page.getByRole("button", { name: "点検を記録" }).click();
  await confirm.getByRole("button", { name: "これで確定する" }).click();
  await expect(page.getByRole("dialog", { name: "点検レポート" })).toBeVisible();
  const sent = (await posts(page)).filter(p => p.path === "/api/register/check");
  expect(sent).toHaveLength(1);
  expect(sent[0].body.denominations).toMatchObject({ "10000": 8, "1000": 1, "500": 1, "100": 1 });
});

test("点検：過不足があると、数え直しの確認のあとに確認画面を出してから記録する（確認は2回）", async ({ mount, page }) => {
  await mount(register, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: openState, session, events, orders, responses: { "/api/register/check": { ...checked, amount: 80000, difference: -1600 } } } satisfies Fixtures });
  await page.getByRole("tab", { name: "点検", exact: true }).click();
  await page.getByRole("textbox", { name: /^.10,000の枚数$/ }).fill("8");
  await page.getByRole("button", { name: "点検を記録" }).click();
  await page.getByRole("dialog", { name: "過不足があります。このまま記録しますか？" }).getByRole("button", { name: "このまま記録する" }).click();
  const confirm = page.getByRole("dialog", { name: "この内容で点検を記録しますか？" });
  await expect(confirm).toBeVisible();
  await expect(confirm.locator(".mismatch")).toContainText("−￥1,600");
  expect((await posts(page)).filter(p => p.path === "/api/register/check"), "2回目の確認までは送らない").toHaveLength(0);
  await confirm.getByRole("button", { name: "これで確定する" }).click();
  await expect(page.getByRole("dialog", { name: "点検レポート" })).toBeVisible();
  expect((await posts(page)).filter(p => p.path === "/api/register/check")).toHaveLength(1);
});

test("精算：過不足があると、数え直しの確認のあとに繰越・預入金・Square を並べた確認画面を出してから精算する", async ({ mount, page }) => {
  const done = orders.map(o => ({ ...o, fulfillmentStatus: "completed" as const, paymentStatus: "paid" as const }));
  const closed = { ...session, status: "closed" as const, closedAt: Date.now(), counted: 80000, expected: 81600, difference: -1600, carryOver: 30000, deposit: 50000, squareReported: 22600, closedStaffName: "相澤", printed: true };
  await mount(register, { hooksConfig: { path: "/register", staff, currentStaff: manager, registerState: openState, session, events, orders: done, responses: { "/api/register/close": closed } } satisfies Fixtures });
  await page.getByRole("tab", { name: "精算", exact: true }).click();
  await page.getByRole("textbox", { name: "Squareアプリの売上" }).fill("22600");
  await page.getByRole("textbox", { name: /^.10,000の枚数$/ }).fill("8");
  await page.getByRole("button", { name: "精算する" }).click();
  await page.getByRole("dialog", { name: "過不足があります。このまま精算しますか？" }).getByRole("button", { name: "このまま精算する" }).click();
  const confirm = page.getByRole("dialog", { name: "この内容で精算して営業を締めますか？" });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole("definition")).toHaveText(["￥80,000", "￥81,600", "−￥1,600", "￥30,000", "￥50,000", "￥22,600", "￥23,100", "−￥500"]);
  await page.screenshot({ path: "test-results/register-confirm-close.png" });
  expect((await posts(page)).filter(p => p.path === "/api/register/close"), "2回目の確認までは送らない").toHaveLength(0);
  await confirm.getByRole("button", { name: "これで確定する" }).click();
  await expect(page.getByRole("dialog", { name: "精算レポート" })).toBeVisible();
  const sent = (await posts(page)).filter(p => p.path === "/api/register/close");
  expect(sent).toHaveLength(1);
  expect(sent[0].body).toMatchObject({ carryOver: 30000, squareReported: 22600 });
});

/** 番号札を印刷できなかった注文を作り、スタッフが「番号を伝えて注文画面に戻る」を選ぶところまで進める。 */
async function chooseTellNumber(page: Page) {
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  await page.getByRole("button", { name: /注文内容を確認する/ }).click();
  await page.getByRole("button", { name: "注文を確定する" }).click();
  await page.getByRole("button", { name: /スタッフ用/ }).click();
  await page.getByRole("textbox", { name: "ID" }).fill("0001");
  await page.getByRole("textbox", { name: "パス" }).fill("2468");
  await page.getByRole("button", { name: "操作を選ぶ" }).click();
  await page.getByRole("button", { name: "番号を伝えて注文画面に戻る" }).click();
}
const kioskFixtures = { role: "kiosk", products, registerState: openState, responses: {
  "/api/orders": { id: "o99", callNumber: "A-07", printing: false, printJobId: null, printProblem: "offline" },
  "/api/staff/sign-in": { token: "t", staffId: "s1", staffName: "相澤", expiresAt: Date.now() + 3_600_000 },
} } satisfies Fixtures;
const kiosk = <Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>;

test("セルフ注文：「番号を伝えて注文画面に戻る」では、呼出番号を大きく見せてから戻る", async ({ mount, page }) => {
  await mount(kiosk, { hooksConfig: kioskFixtures });
  await chooseTellNumber(page);
  const notice = page.getByRole("dialog", { name: "この番号でお呼びします" });
  await expect(notice).toBeVisible();
  await expect(notice.locator(".fuda")).toHaveText("A-07");
  await expect(notice).toContainText("番号札はお出しできませんでした。");
  await expect(notice).toContainText(/\d+秒後に注文画面に戻ります/);
  await expect(page.locator(".product-grid"), "まだ注文画面に戻らない").toHaveCount(0);
  // 担当者は番号を見せる前に外す（お客様用の端末に残さない）。
  expect((await posts(page)).some(p => p.path === "/api/staff/sign-out")).toBe(true);
  // 番号は画面の幅いっぱい近くまで大きく出す。
  const box = await notice.locator(".fuda").boundingBox();
  expect(box?.height ?? 0).toBeGreaterThan(test.info().project.name === "phone" ? 100 : 150);
  await page.screenshot({ path: "test-results/kiosk-number-notice.png" });
  await notice.getByRole("button", { name: "注文画面に戻る" }).click();
  await expect(page.locator(".product-grid")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "この番号でお呼びします" })).toHaveCount(0);
});

test("セルフ注文：呼出番号の画面は、押さなくても20秒で注文画面に戻る", async ({ mount, page }) => {
  await page.clock.install();
  await mount(kiosk, { hooksConfig: kioskFixtures });
  await chooseTellNumber(page);
  const notice = page.getByRole("dialog", { name: "この番号でお呼びします" });
  await expect(notice).toContainText("20秒後に注文画面に戻ります");
  await page.clock.fastForward(19_000);
  await expect(notice).toBeVisible();
  await page.clock.fastForward(1_500);
  await expect(page.locator(".product-grid")).toBeVisible();
});
