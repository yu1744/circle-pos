import { test } from "node:test";
import assert from "node:assert/strict";
import { LOGO_MAX_HEIGHT, LOGO_WIDTH, contentBounds, rasterPixels, toRaster, validLogo } from "../src/lib/printer/raster";

test("白黒の点にする：黒は黒、白（と余白に近い明るさ）は白。幅は8の倍数にそろえて白で埋める", () => {
  // 左半分が黒、右半分が白の 10×2 の画像。
  const light = Array.from({ length: 20 }, (_, i) => (i % 10) < 5 ? 0 : 250);
  const image = toRaster(light, 10, 2);
  assert.equal(image.width, 16);
  assert.equal(image.height, 2);
  const black = rasterPixels(image);
  for (let x = 0; x < 16; x++) assert.equal(black(x, 0), x < 5, `x=${x}`);
  assert.ok(validLogo(image));
});

test("中間の色は点の密度で表す（50%の灰色はおよそ半分が黒）", () => {
  const size = 32, light = new Array(size * size).fill(128);
  const image = toRaster(light, size, size, 1);
  const black = rasterPixels(image);
  let count = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (black(x, y)) count++;
  assert.ok(Math.abs(count / (size * size) - 0.5) < 0.05, String(count));
});

test("余白の切り詰めと、受け取るロゴの形の確認", () => {
  const light = new Array(100).fill(255); light[3 * 10 + 4] = 0; light[6 * 10 + 7] = 10;
  assert.deepEqual(contentBounds(light, 10, 10), { left: 4, top: 3, width: 4, height: 4 });
  assert.equal(contentBounds(new Array(100).fill(255), 10, 10), null);
  assert.equal(validLogo({ width: LOGO_WIDTH + 8, height: 1, data: "" }), false, "幅が大きすぎる");
  assert.equal(validLogo({ width: 8, height: LOGO_MAX_HEIGHT + 1, data: "" }), false, "高さが大きすぎる");
  assert.equal(validLogo({ width: 8, height: 2, data: "AA==" }), false, "点の数が合わない");
  assert.equal(validLogo({ width: 8, height: 2, data: "AAA=" }), true);
});
