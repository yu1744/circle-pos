import { test } from "node:test";
import assert from "node:assert/strict";
import { PRODUCT_IMAGE_MAX_BYTES, PRODUCT_IMAGE_REQUEST_MAX, PRODUCT_IMAGE_SIZE, PRODUCT_IMAGE_STEPS, decodeBase64, fitSize, imageSignatureOk, productImageSchema, productImageUrl, productSchema } from "../src/lib/products/domain";

const product = { name: "焼きそば", price: 400, category: "", imageUrl: "", sortOrder: 1, isAvailable: true, isHidden: false, revision: 0 };
const base64 = (bytes: number[]) => Buffer.from(bytes).toString("base64");
const webp = (size = 64) => [...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBPVP8 "), ...new Array(size).fill(1)];
const jpeg = (size = 64) => [0xff, 0xd8, 0xff, 0xe0, ...new Array(size).fill(1)];

test("商品の画像URL：アップロードした画像の版付きURL・以前からの HTTPS の URL・空欄だけ", () => {
  assert.equal(productImageUrl("p_1", 1760000000000), "/api/product-images/p_1?v=1760000000000");
  for (const imageUrl of ["", productImageUrl("p_1", 1760000000000), "https://example.com/a.jpg"]) assert.equal(productSchema.safeParse({ ...product, imageUrl }).success, true, imageUrl);
  for (const imageUrl of ["/api/product-images/../orders?v=1", "/api/product-images/p1", "/api/product-images/p1?v=1&x=2", "//evil.example/a?v=1", "/api/orders/p1?v=1", "http://example.com/a"]) assert.equal(productSchema.safeParse({ ...product, imageUrl }).success, false, imageUrl);
});
test("縮めた大きさ：縦横比を保ち、長い辺を上限までにする（小さい画像は拡大しない）", () => {
  assert.deepEqual(fitSize(4032, 3024, PRODUCT_IMAGE_SIZE), { width: 640, height: 480 });
  assert.deepEqual(fitSize(1000, 3000, PRODUCT_IMAGE_SIZE), { width: 213, height: 640 });
  assert.deepEqual(fitSize(300, 200, PRODUCT_IMAGE_SIZE), { width: 300, height: 200 });
  assert.deepEqual(fitSize(10000, 1, 240), { width: 240, height: 1 });
});
test("圧縮の段階：最初は 640px・画質0.8 で、だんだん小さく・粗くする", () => {
  assert.deepEqual(PRODUCT_IMAGE_STEPS[0], { size: 640, quality: 0.8 });
  for (let i = 1; i < PRODUCT_IMAGE_STEPS.length; i++) {
    const [a, b] = [PRODUCT_IMAGE_STEPS[i - 1], PRODUCT_IMAGE_STEPS[i]];
    assert.ok(b.size < a.size || (b.size === a.size && b.quality < a.quality), `${i}`);
  }
  // 上限いっぱいの画像を base64 にしても、リクエストの上限に収まる。
  assert.ok(Math.ceil(PRODUCT_IMAGE_MAX_BYTES / 3) * 4 + 1_000 < PRODUCT_IMAGE_REQUEST_MAX);
});
test("画像の中身が名乗った形式（WebP・JPEG）と合うかを確かめる", () => {
  assert.equal(imageSignatureOk("image/webp", Uint8Array.from(webp())), true);
  assert.equal(imageSignatureOk("image/jpeg", Uint8Array.from(jpeg())), true);
  assert.equal(imageSignatureOk("image/webp", Uint8Array.from(jpeg())), false);
  assert.equal(imageSignatureOk("image/jpeg", Uint8Array.from(webp())), false);
  assert.deepEqual([...decodeBase64(base64([1, 2, 255]))], [1, 2, 255]);
});
test("アップロードする画像：形式・base64・大きさ・中身をサーバーで確かめる", () => {
  assert.equal(productImageSchema.safeParse({ contentType: "image/webp", data: base64(webp()) }).success, true);
  assert.equal(productImageSchema.safeParse({ contentType: "image/jpeg", data: base64(jpeg()) }).success, true);
  for (const input of [
    { contentType: "image/png", data: base64(webp()) },
    { contentType: "image/svg+xml", data: base64([...Buffer.from("<svg onload=alert(1)></svg>")]) },
    { contentType: "image/jpeg", data: base64(webp()) },
    { contentType: "image/webp", data: base64([...Buffer.from("<html><script>alert(1)</script></html>")]) },
    { contentType: "image/webp", data: "data:image/webp;base64," + base64(webp()) },
    { contentType: "image/webp", data: base64(webp()).slice(1) },
    { contentType: "image/webp", data: base64(webp(PRODUCT_IMAGE_MAX_BYTES)) },
    { contentType: "image/webp", data: base64(webp()), extra: true },
  ]) assert.equal(productImageSchema.safeParse(input).success, false, JSON.stringify(input).slice(0, 80));
});
