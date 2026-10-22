/**
 * ホーム画面に追加したときのアイコン（PWA）を描いて PNG で書き出す。
 * 使い方: npm run app-icons （図柄を変えたら実行する。出力は手で編集しない）
 * 図柄は画面の番号札と同じ：暖簾の藍の地に、左右に切り欠きのある山吹の札。札にはミシン目と、呼出番号・文字の行を表す線を入れる。
 * 札はアイコンの中央の8割（マスクされても欠けない範囲）に収め、そのままマスク用のアイコンにも使う。
 * 依存パッケージを増やさないよう、PNG は Node の zlib だけで書き出す。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const NOREN = [0x16, 0x30, 0x49], TICKET = [0xe8, 0xa3, 0x17];
/** 縁をなめらかにするため、1ピクセルを SAMPLES×SAMPLES に分けて色を平均する。 */
const SAMPLES = 4;

/** 図柄。座標はアイコンの幅を1とした割合。 */
function colorAt(x: number, y: number) {
  const cx = 0.5, cy = 0.5, hw = 0.33, hh = 0.2, radius = 0.045, notch = 0.065;
  const dx = Math.max(Math.abs(x - cx) - (hw - radius), 0), dy = Math.max(Math.abs(y - cy) - (hh - radius), 0);
  const inTicket = dx * dx + dy * dy <= radius * radius;
  const inNotch = Math.hypot(x - (cx - hw), y - cy) < notch || Math.hypot(x - (cx + hw), y - cy) < notch;
  if (!inTicket || inNotch) return NOREN;
  // ミシン目（札の左寄りの点線）。
  const perforation = Math.abs(x - 0.36) < 0.009 && y > cy - hh + 0.04 && y < cy + hh - 0.04 && Math.floor((y - (cy - hh)) / 0.034) % 2 === 0;
  // 呼出番号（太い線）と文字の行（細い線）。
  const bar = (x0: number, x1: number, y0: number, y1: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  const lines = bar(0.42, 0.76, 0.395, 0.475) || bar(0.42, 0.68, 0.52, 0.55) || bar(0.42, 0.72, 0.59, 0.615);
  return perforation || lines ? NOREN : TICKET;
}

function render(size: number) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const sum = [0, 0, 0];
    for (let sy = 0; sy < SAMPLES; sy++) for (let sx = 0; sx < SAMPLES; sx++) {
      const c = colorAt((px + (sx + 0.5) / SAMPLES) / size, (py + (sy + 0.5) / SAMPLES) / size);
      for (let k = 0; k < 3; k++) sum[k] += c[k];
    }
    const o = (py * size + px) * 4;
    for (let k = 0; k < 3; k++) rgba[o + k] = Math.round(sum[k] / (SAMPLES * SAMPLES));
    rgba[o + 3] = 255;
  }
  return rgba;
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (data: Buffer) => { let c = 0xffffffff; for (const b of data) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type: string, data: Buffer) {
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
function png(size: number, rgba: Buffer) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 6;
  // 各行の先頭にフィルタの種類（0：なし）を付ける。
  const rows = Buffer.concat(Array.from({ length: size }, (_, y) => Buffer.concat([Buffer.from([0]), rgba.subarray(y * size * 4, (y + 1) * size * 4)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

// マニフェスト用（public/icons）と、ブラウザのタブ・iPhone/iPad のホーム画面用（Next.js の src/app/icon.png・apple-icon.png）。
const outputs: [string, number][] = [["public/icons/icon-192.png", 192], ["public/icons/icon-512.png", 512], ["src/app/icon.png", 64], ["src/app/apple-icon.png", 180]];
mkdirSync("public/icons", { recursive: true });
for (const [file, size] of outputs) { writeFileSync(file, png(size, render(size))); console.log(`${file}（${size}×${size}）`); }
