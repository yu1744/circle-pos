import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { StoreManager } from "../src/components/store-manager";
import { DeviceSettingsManager } from "../src/components/devices";
import { ReceiptIssuer } from "../src/components/receipts";
import type { Fixtures } from "./mocks/fixtures";
import { clerk, manager, orders, staff } from "./data";

/** 店舗情報のタブ：店舗の情報とロゴを入れ、レシートの見本で確かめる。どちらも Firestore に置き、保存は責任者だけ。 */
const posts = (page: Page) => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts ?? []);
const store = { name: "サンプル店", address: ["〒000-0000 東京都架空区見本町1-2-3", "見本ビル2F"], url: "https://example.com", tel: "03-0000-0000", registrationNumber: "" };
const mountStore = (mount: (jsx: React.JSX.Element, options: { hooksConfig: Fixtures }) => Promise<unknown>, fixtures: Partial<Fixtures>) =>
  mount(<Shell tabbed fill title="店舗情報" subtitle="レシートに印字する店舗の情報とロゴ" manual="store"><StoreManager/></Shell>, { hooksConfig: { path: "/store", staff, currentStaff: manager, store, ...fixtures } });
/** テストの中で、白地に黒い四角の PNG を作る（アップロードする画像の代わり）。 */
async function samplePng(page: Page) {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 400; canvas.height = 200;
    const context = canvas.getContext("2d")!; context.fillStyle = "#fff"; context.fillRect(0, 0, 400, 200);
    context.fillStyle = "#000"; context.fillRect(100, 50, 200, 100);
    return canvas.toDataURL("image/png");
  });
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

test("店舗情報：入力した内容がレシートの見本に映り、責任者は保存でき、間違った登録番号では保存できない", async ({ mount, page }) => {
  await mountStore(mount, {});
  const panel = page.locator(".store-panel"), preview = page.locator(".receipt-preview-paper");
  await expect(panel.getByLabel("店名")).toHaveValue("サンプル店");
  await expect(preview).toContainText("見本ビル2F");
  await expect(preview.locator(".receipt-preview-name")).toHaveText("サンプル店");
  const save = panel.getByRole("button", { name: "店舗の情報を保存" });
  await expect(save).toBeDisabled();
  await panel.getByLabel("店名").fill("そらカフェ");
  await expect(preview).toContainText("そらカフェ");
  await panel.getByLabel(/登録番号/).fill("T123");
  await expect(panel.getByText("登録番号は T と13桁の数字です。")).toBeVisible();
  await expect(save).toBeDisabled();
  await panel.getByLabel(/登録番号/).fill("t1234567890123");
  await expect(preview).toContainText("登録番号 T1234567890123");
  // 担当とメールも見本に映す。形の違うメールでは保存できない。
  await panel.getByLabel(/メール/).fill("shop@");
  await expect(panel.getByText("メールアドレスの形で入力してください。")).toBeVisible();
  await expect(save).toBeDisabled();
  await panel.getByLabel(/メール/).fill("shop@example.com");
  await panel.getByLabel(/担当/).fill("模擬店係 山田");
  await expect(preview).toContainText("shop@example.com");
  await expect(preview).toContainText("担当 模擬店係 山田");
  // 末尾の Powered by の下に、SoLaLabs の住所とホームページを出す。
  await expect(preview.locator(".receipt-preview-powered")).toContainText("東京都渋谷区道玄坂1丁目10番8号");
  await expect(preview.locator(".receipt-preview-powered")).toContainText("solalabs.jp");
  await page.screenshot({ path: "test-results/store-settings-contact.png" });
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "店舗の情報を保存しました" })).toHaveText(/店舗の情報を保存しました/);
  expect((await posts(page)).find(p => p.path === "/api/settings/store")?.body).toMatchObject({ name: "そらカフェ", registrationNumber: "T1234567890123", email: "shop@example.com", contact: "模擬店係 山田", staffToken: manager.token });
});

test("店舗ロゴ：画像を選ぶと白黒のプレビューと見本に映り、保存すると印刷用の点を送る", async ({ mount, page }) => {
  await mountStore(mount, {});
  await expect(page.locator(".logo-panel")).toContainText("登録されていません");
  await page.getByLabel("店舗ロゴの画像").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await samplePng(page) });
  await expect(page.getByRole("img", { name: "保存前の店舗ロゴ" })).toBeVisible();
  await expect(page.locator(".receipt-preview-logo")).toBeVisible();
  await page.screenshot({ path: "test-results/store-manager.png" });
  await page.getByRole("button", { name: "このロゴを保存" }).click();
  await expect(page.getByRole("status").filter({ hasText: "店舗ロゴを保存しました" })).toHaveText(/店舗ロゴを保存しました/);
  const body = (await posts(page)).find(p => p.path === "/api/settings/store-logo")?.body as { raster: { width: number; height: number; data: string } };
  // 黒い四角だけが残るよう余白を切り詰め、幅 256 ドット以内に縮める（200×100 → 200×100）。送るのは白黒の点だけ（16KB の上限に収まる）。
  expect(body.raster.width % 8).toBe(0);
  expect(body.raster.width).toBeLessThanOrEqual(256);
  expect(body.raster.height).toBe(100);
  expect(JSON.stringify(body).length).toBeLessThan(16_384);
});

test("下部メッセージは保存でき、番号札・領収書・クーポンの見本にも反映する", async ({ mount, page }) => {
  await mountStore(mount, {});
  const message = "ご来店ありがとうございます。\nまたのお越しをお待ちしております。";
  await page.getByLabel("下部のメッセージ（任意）").fill(message);
  const preview = page.locator(".receipt-preview-paper");
  await expect(preview.locator(".receipt-message")).toHaveText(message);
  for (const [kind, title] of [["ticket", "番号札"], ["receipt", "領収書"], ["coupon", "クーポン"], ["sale", "レシート"]]) {
    await page.getByLabel("見本の種類").selectOption(kind);
    await expect(preview).toHaveAttribute("aria-label", `${title}の見本`);
    await expect(preview.locator(".receipt-message")).toHaveText(message);
    if (kind === "ticket") await expect(preview).toContainText("A-01");
    await page.screenshot({ path: test.info().outputPath(`preview-${kind}.png`), fullPage: true });
  }
  await page.getByRole("button", { name: "店舗の情報を保存" }).click();
  expect((await posts(page)).find(post => post.path === "/api/settings/store")?.body).toMatchObject({ receiptMessage: message });
});

test("決済マークはチェックしたものだけ番号札の見本と保存内容に反映し、全解除もできる", async ({ mount, page }) => {
  await mountStore(mount, { store: { ...store, paymentMethods: ["visa", "jcb"] } });
  await page.getByLabel("見本の種類").selectOption("ticket");
  await expect(page.getByRole("checkbox", { name: "Visa", exact: true })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Suica", exact: true })).not.toBeChecked();
  const first = await page.locator(".receipt-preview-payment-row").evaluate(canvas => (canvas as HTMLCanvasElement).toDataURL());
  await page.getByRole("checkbox", { name: "Visa", exact: true }).uncheck();
  await expect.poll(() => page.locator(".receipt-preview-payment-row").evaluate(canvas => (canvas as HTMLCanvasElement).toDataURL())).not.toBe(first);
  // 実際の保存後の購読更新を再現する（モックのpostはFirestoreを書き換えない）。
  await page.evaluate(store => (window as unknown as { __updateFixtures: (patch: unknown) => void }).__updateFixtures({ store: { ...store, paymentMethods: ["jcb"] } }), store);
  await page.getByRole("button", { name: "店舗の情報を保存" }).click();
  expect((await posts(page)).find(post => post.path === "/api/settings/store")?.body).toMatchObject({ paymentMethods: ["jcb"] });
  await page.getByRole("checkbox", { name: "JCB", exact: true }).uncheck();
  await expect(page.locator(".receipt-preview-payment-row")).toHaveCount(0);
  await page.getByRole("button", { name: "店舗の情報を保存" }).click();
  expect((await posts(page)).filter(post => post.path === "/api/settings/store").at(-1)?.body).toMatchObject({ paymentMethods: [] });
});

test("店舗ロゴ：登録済みのロゴを外せる。責任者でなければ店舗の情報もロゴも変えられない", async ({ mount, page }) => {
  const logo = { width: 8, height: 1, data: "/w==" };
  const component = await mountStore(mount, { storeLogo: logo });
  await page.getByRole("button", { name: "ロゴを外す" }).click();
  await page.getByRole("button", { name: "外す", exact: true }).click();
  await expect.poll(async () => (await posts(page)).find(p => p.path === "/api/settings/store-logo")?.body).toEqual({ staffToken: manager.token, raster: null });
  await (component as { unmount: () => Promise<void> }).unmount();
  await mountStore(mount, { currentStaff: clerk, storeLogo: logo });
  await expect(page.locator(".store-panel").getByLabel("店名")).toBeDisabled();
  await expect(page.getByRole("button", { name: "画像を選ぶ" })).toBeDisabled();
  await expect(page.getByText("責任者だけが変えられます").first()).toBeVisible();
});

test("機器設定の画面には店舗の情報を出さない（店舗情報のタブに分けた）", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="機器設定" subtitle="レシートプリンタ・QRリーダー" manual="devices"><DeviceSettingsManager/></Shell>, { hooksConfig: { path: "/devices", staff, currentStaff: manager, store } satisfies Fixtures });
  await expect(page.locator(".device-panel").first()).toBeVisible();
  await expect(page.locator(".store-panel")).toHaveCount(0);
});

test("領収書：発行者に店舗の情報（店名・住所・電話）を出し、未設定なら警告する", async ({ mount, page }) => {
  const paid = orders.filter(o => o.paymentStatus === "paid");
  const issuer = await mount(<Shell tabbed fill title="領収書" subtitle="領収書の発行・再発行" manual="receipts"><ReceiptIssuer/></Shell>, { hooksConfig: { path: "/receipts", staff, currentStaff: clerk, store, responses: { "/api/orders/history": { orders: paid, truncated: false } } } satisfies Fixtures });
  await page.getByRole("radio", { name: "金額を入力" }).click();
  const paper = page.locator(".receipt-paper .receipt-issuer");
  for (const text of ["サンプル店", "〒000-0000 東京都架空区見本町1-2-3", "見本ビル2F", "TEL 03-0000-0000"]) await expect(paper).toContainText(text);
  await expect(paper).not.toContainText("登録番号");
  await expect(page.getByText(/店舗名が未設定です/)).toHaveCount(0);
  await issuer.unmount();
  await mount(<Shell tabbed fill title="領収書" subtitle="領収書の発行・再発行" manual="receipts"><ReceiptIssuer/></Shell>, { hooksConfig: { path: "/receipts", staff, currentStaff: clerk, responses: { "/api/orders/history": { orders: paid, truncated: false } } } satisfies Fixtures });
  await page.getByRole("radio", { name: "金額を入力" }).click();
  await expect(page.getByText(/店舗名が未設定です/)).toBeVisible();
});
