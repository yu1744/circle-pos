/**
 * レシートの先頭に印刷するロゴを、感熱プリンタ用の白黒の点（1ドット1ビット）に変換して src/lib/printer/logo.ts に書き出す。
 * 使い方: npm run receipt-logo [-- 画像のパス] （省略時は assets/solalabs-logo.png）
 * PNG（8ビット・インターレースなし・RGB/RGBA/グレー）を Node の zlib だけで読み、透明は白として、余白を切り詰めてから幅 WIDTH に縮める。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

/** 58mm 紙の印字幅（420 ドット）に左右の余白を残して収まる幅（約40mm）。80mm 紙でも中央に出る。8の倍数にする（1行をバイト単位で送るため）。 */
const WIDTH = 320;
/** この明るさより暗い点を黒にする（0〜255）。 */
const THRESHOLD = 160;

function decodePng(file: Buffer) {
  if (file.readUInt32BE(0) !== 0x89504e47) throw new Error("PNG ではありません。");
  let offset = 8, width = 0, height = 0, depth = 0, colorType = 0, interlace = 0;
  const data: Buffer[] = [];
  while (offset < file.length) {
    const length = file.readUInt32BE(offset), type = file.toString("ascii", offset + 4, offset + 8), body = file.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") { width = body.readUInt32BE(0); height = body.readUInt32BE(4); depth = body[8]; colorType = body[9]; interlace = body[12]; }
    if (type === "IDAT") data.push(body);
    offset += 12 + length;
  }
  const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[colorType];
  if (depth !== 8 || !channels || interlace) throw new Error("8ビット・インターレースなしの RGB/RGBA/グレーの PNG にしてください。");
  const raw = inflateSync(Buffer.concat(data)), stride = width * channels, pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? pixels[y * stride + x - channels] : 0, up = y ? pixels[(y - 1) * stride + x] : 0, upLeft = y && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
      const paeth = () => { const p = left + up - upLeft, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - upLeft); return a <= b && a <= c ? left : b <= c ? up : upLeft; };
      const predictor = [0, left, up, (left + up) >> 1, paeth()][filter];
      pixels[y * stride + x] = (row[x] + predictor) & 0xff;
    }
  }
  // 明るさ（0〜255）。透明な部分は白にする。
  const light = new Float64Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const p = pixels.subarray(i * channels, i * channels + channels);
    const [r, g, b] = channels >= 3 ? [p[0], p[1], p[2]] : [p[0], p[0], p[0]];
    const alpha = channels === 4 ? p[3] / 255 : channels === 2 ? p[1] / 255 : 1;
    light[i] = (0.299 * r + 0.587 * g + 0.114 * b) * alpha + 255 * (1 - alpha);
  }
  return { width, height, light };
}

const source = process.argv[2] ?? "assets/solalabs-logo.png";
const { width, height, light } = decodePng(readFileSync(source));
// 余白を切り詰める。
let top = height, bottom = -1, left = width, right = -1;
for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (light[y * width + x] < THRESHOLD) { top = Math.min(top, y); bottom = Math.max(bottom, y); left = Math.min(left, x); right = Math.max(right, x); }
if (bottom < 0) throw new Error("ロゴに暗い部分がありません。");
const scale = (right - left + 1) / WIDTH, outHeight = Math.max(1, Math.round((bottom - top + 1) / scale)), bytesPerRow = WIDTH / 8;
const raster = Buffer.alloc(bytesPerRow * outHeight);
for (let y = 0; y < outHeight; y++) for (let x = 0; x < WIDTH; x++) {
  // 縮める先の1ドットに入る元の点の明るさを平均する。
  const x0 = left + Math.floor(x * scale), x1 = Math.max(x0 + 1, left + Math.floor((x + 1) * scale)), y0 = top + Math.floor(y * scale), y1 = Math.max(y0 + 1, top + Math.floor((y + 1) * scale));
  let sum = 0, count = 0;
  for (let sy = y0; sy < Math.min(y1, height); sy++) for (let sx = x0; sx < Math.min(x1, width); sx++) { sum += light[sy * width + sx]; count++; }
  if (count && sum / count < THRESHOLD) raster[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
}
const output = "src/lib/printer/logo.ts";
writeFileSync(output, `/**
 * レシートの先頭に印刷するロゴ（${source} から scripts/receipt-logo.ts で作成。手で編集しない）。
 * 1ドット1ビット・左から右・1が黒。幅 ${WIDTH} ドット（約40mm）。
 */
export const RECEIPT_LOGO = { width: ${WIDTH}, height: ${outHeight}, data: "${raster.toString("base64")}" };
`);
console.log(`${output} を書き出しました（${WIDTH}×${outHeight} ドット、${raster.length} バイト）。`);
