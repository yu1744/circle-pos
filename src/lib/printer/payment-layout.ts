import { PAYMENT_BRANDS } from "./payments";
import { DEFAULT_PAYMENT_METHODS, type PaymentMethod } from "../store/payment-methods";
import { rasterPixels, type RasterImage } from "./raster";

/** 選択したマークだけを紙幅に合わせて並べる。印字と画面の見本で共用する。 */
export function paymentRows(selected: PaymentMethod[] = DEFAULT_PAYMENT_METHODS, width = 576): RasterImage[] {
  const images = DEFAULT_PAYMENT_METHODS.filter(id => selected.includes(id)).map(id => PAYMENT_BRANDS[id]);
  const columns = Math.max(1, Math.floor(width / 88));
  const result: RasterImage[] = [];
  for (let start = 0; start < images.length; start += columns) {
    const row = images.slice(start, start + columns), height = Math.max(...row.map(image => image.height)) + 8;
    const paddedWidth = Math.floor(width / 8) * 8;
    const bytes = new Uint8Array(paddedWidth / 8 * height);
    row.forEach((image, index) => {
      const at = rasterPixels(image);
      const left = Math.floor((paddedWidth - row.length * 88) / 2 + index * 88 + (88 - image.width) / 2);
      const top = Math.floor((height - image.height) / 2);
      for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
        if (at(x, y)) { const px = left + x; bytes[(top + y) * (paddedWidth / 8) + (px >> 3)] |= 0x80 >> (px & 7); }
      }
    });
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    result.push({ width: paddedWidth, height, data: btoa(binary) });
  }
  return result;
}
