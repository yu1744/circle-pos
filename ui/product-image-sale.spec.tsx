import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { MenuManager } from "../src/components/menu-manager";
import { ProductPrice } from "../src/components/product-price";
import type { Fixtures } from "./mocks/fixtures";
import { manager, products, staff } from "./data";

/** メニュー管理の商品画像（端末で縮めてから保存）と、セール価格（元の価格に斜線を引いて見せる）。 */
const posts = (page: Page) => page.evaluate(() => (window as unknown as { __posts?: { path: string; body: Record<string, unknown> }[] }).__posts ?? []);
const mountMenu = (mount: (jsx: React.JSX.Element, options: { hooksConfig: Fixtures }) => Promise<unknown>, list = products, responses: Record<string, unknown> = {}) =>
  mount(<Shell tabbed fill title="メニュー管理" subtitle="商品・価格・販売状態" manual="menu"><MenuManager/></Shell>, { hooksConfig: { path: "/menu", products: list, staff, currentStaff: manager, responses } });
/** 一覧はページ送りなので（スマートフォンでは1ページの件数が少ない）、その商品が出るまで「次へ」で送る。 */
async function showProduct(page: Page, name: string) {
  const row = page.locator(".management-product").filter({ hasText: name });
  for (let i = 0; i < 10 && !(await row.count()); i++) await page.getByRole("button", { name: "次のページ" }).click();
  return row;
}
/** 大きな写真の代わりに、細かい模様の大きな PNG をブラウザで作る（そのままでは上限を大きく超える）。 */
const bigPng = (page: Page) => page.evaluate(async () => {
  const canvas = document.createElement("canvas"); canvas.width = 3000; canvas.height = 2000;
  const context = canvas.getContext("2d")!, image = context.createImageData(3000, 2000);
  for (let i = 0; i < image.data.length; i++) image.data[i] = (i * 2654435761) >>> 24 & 255;
  context.putImageData(image, 0, 0);
  const blob = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!), "image/png"));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = ""; for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
});

test("画像を選ぶと、端末で 640px 以内・上限以下に縮めて保存し、版が進んだまま商品を保存できる", async ({ mount, page }) => {
  await mountMenu(mount, products, { "/api/products/p0/image": { ok: true, imageUrl: "/api/product-images/p0?v=1760000000000", revision: 2 } });
  await page.locator(".management-product").filter({ hasText: products[0].name }).click();
  await expect(page.getByText("画像なし")).toBeVisible();
  await page.getByLabel("商品名", { exact: true }).fill("ソース焼きそば");
  const png = Buffer.from(await bigPng(page), "base64");
  expect(png.length).toBeGreaterThan(1_000_000);
  await page.getByLabel("商品画像のファイル").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("status").filter({ hasText: "画像を保存しました" })).toBeVisible();
  const upload = (await posts(page)).find(p => p.path === "/api/products/p0/image")!.body as { revision: number; image: { contentType: string; data: string } };
  expect(upload.revision).toBe(1);
  expect(upload.image.contentType).toBe("image/webp");
  expect(upload.image.data.length).toBeLessThanOrEqual(Math.ceil(280_000 / 3) * 4);
  const size = await page.evaluate(async data => { const bitmap = await createImageBitmap(await (await fetch(`data:image/webp;base64,${data}`)).blob()); return [bitmap.width, bitmap.height]; }, upload.image.data);
  expect(Math.max(...size)).toBeLessThanOrEqual(640);
  expect(size[0] / size[1]).toBeCloseTo(1.5, 1);
  await expect(page.getByRole("img", { name: "いまの商品画像" })).toHaveAttribute("src", "/api/product-images/p0?v=1760000000000");
  // 画像の保存で書きかけの入力は消えず、保存は新しい版・新しい画像URLで送る。
  await expect(page.getByLabel("商品名", { exact: true })).toHaveValue("ソース焼きそば");
  await page.screenshot({ path: "test-results/product-image.png" });
  await page.getByRole("button", { name: "商品を保存" }).click();
  const saved = (await posts(page)).find(p => p.path === "/api/products/p0")!.body;
  expect(saved).toMatchObject({ name: "ソース焼きそば", revision: 2, imageUrl: "/api/product-images/p0?v=1760000000000" });
  expect(saved.salePrice).toBeUndefined();
});

test("画像を外すときは確かめてから送る。保存前の新しい商品には画像を付けられない", async ({ mount, page }) => {
  const list = products.map(p => p.id === "p1" ? { ...p, imageUrl: "/api/product-images/p1?v=1" } : p);
  await mountMenu(mount, list, { "/api/products/p1/image": { ok: true, imageUrl: "", revision: 2 } });
  await (await showProduct(page, products[1].name)).click();
  await page.getByRole("button", { name: "画像を外す" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "外す" }).click();
  await expect(page.getByRole("status").filter({ hasText: "画像を外しました。" })).toBeVisible();
  expect((await posts(page)).at(-1)).toEqual({ path: "/api/products/p1/image", body: { staffToken: manager.token, revision: 1, image: null } });
  await expect(page.getByText("画像なし")).toBeVisible();
  await page.getByRole("button", { name: "商品を追加" }).click();
  await expect(page.getByText("画像は、商品を保存したあとに追加できます。", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "画像を選ぶ" })).toHaveCount(0);
});

test("セール価格：一覧に元の価格（斜線）とセール価格を並べ、元の価格より安い値だけを保存する", async ({ mount, page }) => {
  const list = products.map(p => p.id === "p1" ? { ...p, salePrice: 400 } : p);
  await mountMenu(mount, list);
  const row = (await showProduct(page, products[1].name));
  await expect(row.locator("s")).toHaveText("元の価格 ￥500");
  await expect(row.locator("strong").last()).toContainText("￥400");
  await row.click();
  const field = page.getByLabel("セール価格（円・空欄でなし）", { exact: true }).first();
  await expect(field).toHaveValue("400");
  await field.fill("500");
  await page.getByRole("button", { name: "商品を保存" }).click();
  await expect(page.getByRole("alert")).toHaveText("セール価格は、税込価格より安い整数にしてください（セールをやめるときは空欄）。");
  expect((await posts(page)).filter(p => p.path === "/api/products/p1")).toEqual([]);
  await field.fill("350");
  await page.getByRole("button", { name: "商品を保存" }).click();
  expect((await posts(page)).at(-1)?.body).toMatchObject({ price: 500, salePrice: 350 });
  // 空欄にするとセールをやめる（null を送って外す）。
  await (await showProduct(page, products[1].name)).click();
  await page.getByLabel("セール価格（円・空欄でなし）", { exact: true }).first().fill("");
  await page.getByRole("button", { name: "商品を保存" }).click();
  expect((await posts(page)).at(-1)?.body).toMatchObject({ price: 500, salePrice: null });
});

test("注文画面の価格：セール中は元の価格に斜線を引き、セール価格を強調する。セールでなければ今までどおり", async ({ mount, page }) => {
  await mount(<div className="kiosk-app"><div className="product-bottom" data-testid="sale"><ProductPrice product={{ price: 500, salePrice: 400 }} tax/></div><div className="product-bottom" data-testid="plain"><ProductPrice product={{ price: 500 }} tax/></div><div data-testid="line"><ProductPrice product={{ price: 500, salePrice: 400 }} quantity={3}/></div></div>);
  const sale = page.getByTestId("sale");
  await expect(sale.locator("s")).toHaveText("元の価格 ￥500");
  await expect(sale.locator("s")).toHaveCSS("text-decoration-line", "line-through");
  await expect(sale.locator("strong")).toHaveText("セール価格 ￥400税込");
  expect(await sale.locator("strong").evaluate(e => getComputedStyle(e).color)).not.toBe(await sale.locator("s").evaluate(e => getComputedStyle(e).color));
  await expect(page.getByTestId("plain").locator("s")).toHaveCount(0);
  await expect(page.getByTestId("plain")).toHaveText("￥500税込");
  await expect(page.getByTestId("line").locator("s")).toHaveText("元の価格 ￥1,500");
  await expect(page.getByTestId("line").locator("strong")).toHaveText("セール価格 ￥1,200");
  await page.screenshot({ path: "test-results/product-price.png" });
});
