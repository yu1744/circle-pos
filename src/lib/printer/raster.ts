/**
 * 画像をレシートプリンタ用の白黒の点（1ドット1ビット・左から右・1が黒）にする。ブラウザ（店舗ロゴのアップロード）とテストで使う純粋な関数。
 * light は明るさ（0〜255、透明は白にしてから渡す）。幅は8の倍数にそろえ、余りは白で埋める。
 * 中間の色は誤差拡散（Floyd–Steinberg）で濃さを点の密度にする。gamma が 1 より大きいと中間の色を濃くする（薄い色のロゴが飛ばないように）。
 */
export type RasterImage = { width: number; height: number; data: string };
/** 店舗ロゴの幅（ドット）。80mm 紙の印字幅 576 ドットのうち、番号札が長くならない大きさ。 */
export const LOGO_WIDTH = 256;
/** 店舗ロゴの高さの上限（ドット）。縦長の画像で紙を使いすぎないように。 */
export const LOGO_MAX_HEIGHT = 256;
/** 余白を切り詰めるとき、これより明るい点を白（余白）とみなす。 */
export const BLANK_LIGHT = 235;

export function toRaster(light: ArrayLike<number>, width: number, height: number, gamma = 1.8): RasterImage {
  const padded = Math.ceil(width / 8) * 8;
  const values = new Float64Array(padded * height).fill(255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const value = light[y * width + x];
    // 余白に近い明るい点は白にする（白地に点が散らないように）。
    values[y * padded + x] = value >= BLANK_LIGHT ? 255 : 255 * Math.pow(value / 255, gamma);
  }
  const bytesPerRow = padded / 8, raster = new Uint8Array(bytesPerRow * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < padded; x++) {
    const i = y * padded + x, value = values[i], black = value < 128;
    if (black) raster[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
    const error = value - (black ? 0 : 255);
    if (x + 1 < padded) values[i + 1] += error * 7 / 16;
    if (y + 1 < height) {
      if (x > 0) values[i + padded - 1] += error * 3 / 16;
      values[i + padded] += error * 5 / 16;
      if (x + 1 < padded) values[i + padded + 1] += error / 16;
    }
  }
  let binary = "";
  for (const byte of raster) binary += String.fromCharCode(byte);
  return { width: padded, height, data: btoa(binary) };
}

/** 白黒の点を、画面のプレビュー用に「黒の点か」の並びに戻す。 */
export function rasterPixels(image: RasterImage) {
  const bytes = Uint8Array.from(atob(image.data), c => c.charCodeAt(0)), bytesPerRow = image.width / 8;
  return (x: number, y: number) => (bytes[y * bytesPerRow + (x >> 3)] & (0x80 >> (x & 7))) !== 0;
}

/** 余白（明るい点だけの行・列）を切り詰めた範囲。絵がなければ null。 */
export function contentBounds(light: ArrayLike<number>, width: number, height: number) {
  let top = height, bottom = -1, left = width, right = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (light[y * width + x] < BLANK_LIGHT) {
    if (y < top) top = y; if (y > bottom) bottom = y; if (x < left) left = x; if (x > right) right = x;
  }
  return bottom < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/** 印刷できる店舗ロゴか（形と大きさ）。サーバーで受け取るときに確かめる。 */
export function validLogo(image: RasterImage) {
  if (!Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width <= 0 || image.height <= 0) return false;
  if (image.width % 8 || image.width > LOGO_WIDTH || image.height > LOGO_MAX_HEIGHT) return false;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(image.data)) return false;
  return Math.floor(image.data.length * 3 / 4) - (image.data.match(/=+$/)?.[0].length ?? 0) === image.width / 8 * image.height;
}
