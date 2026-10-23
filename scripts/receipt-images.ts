/**
 * レシートに印刷する画像を、感熱プリンタ用の白黒の点（1ドット1ビット）に変換して src/lib/printer/ に書き出す。
 * 使い方: npm run receipt-images （画像を差し替えたら実行する。出力は手で編集しない）
 * PNG（8ビット・インターレースなし・RGB/RGBA/グレー）を Node の zlib だけで読む。透明は白として、余白を切り詰めてから幅 width に縮める。
 * 黒一色のロゴは明るさのしきい値で、カラーのロゴ（カード・電子マネー）は誤差拡散（濃さを点の密度で表す）で白黒にする。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

type Gray = { width: number; height: number; light: Float64Array };
/**
 * 作る画像。crop は元の画像から切り出す範囲（ピクセル）。width は仕上がりの幅（8の倍数）。
 * group が同じものは同じ倍率で縮める（width は一番幅の広いものに使い、ほかは中身の幅に合わせる）。段ごとにロゴの大きさがそろう。
 * gamma は 1 より大きいと中間の色を濃くする（薄い色の多いロゴが、白黒にしたときに飛ばないように）。
 */
type Part = { name: string; source: string; crop?: { x: number; y: number; width: number; height: number }; width: number; mode: "threshold" | "dither"; group?: string; gamma?: number };
type Output = { file: string; comment: string; parts: Part[]; exportName: string; single: boolean };

/** 元画像を幅2048として見たときの各マークの領域。印字用データを個別に作り、選択できるようにする。 */
const paymentPart = (name: string, x: number, y: number, width: number, height: number): Part => ({
  name, source: "assets/square-payments.png", width: 80, mode: "dither", group: "payments",
  crop: { x: Math.round(x * 12160 / 2048), y: Math.round(y * 12160 / 2048), width: Math.round(width * 12160 / 2048), height: Math.round(height * 12160 / 2048) },
});

const OUTPUTS: Output[] = [
  {
    file: "src/lib/printer/logo.ts", exportName: "RECEIPT_LOGOS", single: false,
    comment: "レシートのロゴ。poweredBy は末尾の「Powered by」に添える SoLaLabs のロゴ（幅 224 ドット）。\n * 店舗のロゴはリポジトリに置かず、「店舗情報」で責任者がアップロードする（Firestore の settings/storeLogo）。",
    parts: [
      { name: "poweredBy", source: "assets/solalabs-logo.png", width: 224, mode: "threshold" },
    ],
  },
  {
    file: "src/lib/printer/payments.ts", exportName: "PAYMENT_BRANDS", single: false,
    comment: "番号札に印刷するお支払い方法のマーク。店舗情報で選んだものだけを並べるため、個別に切り出す。",
    parts: [
      paymentPart("visa", 360, 0, 155, 120), paymentPart("mastercard", 540, 0, 140, 120),
      paymentPart("amex", 700, 0, 125, 120), paymentPart("jcb", 850, 0, 135, 120),
      paymentPart("diners", 1000, 0, 135, 120), paymentPart("discover", 1170, 0, 125, 120),
      paymentPart("quicpay", 1320, 0, 145, 120), paymentPart("id", 1490, 0, 135, 120),
      paymentPart("applepay", 1785, 0, 135, 120), paymentPart("suica", 360, 145, 155, 125),
      paymentPart("pasmo", 545, 145, 140, 125), paymentPart("kitaca", 725, 145, 140, 125),
      paymentPart("toica", 900, 145, 150, 125), paymentPart("manaca", 1090, 145, 155, 125),
      paymentPart("icoca", 1290, 145, 145, 125), paymentPart("sugoca", 1470, 145, 155, 125),
      paymentPart("nimoca", 1665, 145, 170, 125), paymentPart("hayakaken", 1870, 145, 175, 125),
    ],
  },
];
/** しきい値で白黒にするとき、この明るさより暗い点を黒にする（0〜255）。 */
const THRESHOLD = 160;
/** 余白を切り詰めるとき、この明るさより暗い点を絵の一部とみなす（色の薄いロゴも残す）。これより明るい点は白にする（白地に点が散らないように）。 */
const TRIM = 235;

function decodePng(file: Buffer): Gray {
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
      let predictor = 0;
      if (filter === 1) predictor = left; else if (filter === 2) predictor = up; else if (filter === 3) predictor = (left + up) >> 1;
      else if (filter === 4) { const p = left + up - upLeft, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - upLeft); predictor = a <= b && a <= c ? left : b <= c ? up : upLeft; }
      pixels[y * stride + x] = (row[x] + predictor) & 0xff;
    }
  }
  // 明るさ（0〜255）。透明な部分は白にする。
  const light = new Float64Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const o = i * channels;
    const [r, g, b] = channels >= 3 ? [pixels[o], pixels[o + 1], pixels[o + 2]] : [pixels[o], pixels[o], pixels[o]];
    const alpha = channels === 4 ? pixels[o + 3] / 255 : channels === 2 ? pixels[o + 1] / 255 : 1;
    light[i] = (0.299 * r + 0.587 * g + 0.114 * b) * alpha + 255 * (1 - alpha);
  }
  return { width, height, light };
}

/** 切り出した範囲の中で、余白を切り詰めた絵の範囲。 */
function bounds(image: Gray, part: Part) {
  const crop = part.crop ?? { x: 0, y: 0, width: image.width, height: image.height };
  let top = Infinity, bottom = -1, left = Infinity, right = -1;
  for (let y = crop.y; y < Math.min(crop.y + crop.height, image.height); y++) for (let x = crop.x; x < Math.min(crop.x + crop.width, image.width); x++)
    if (image.light[y * image.width + x] < (part.mode === "dither" ? TRIM : THRESHOLD)) { top = Math.min(top, y); bottom = Math.max(bottom, y); left = Math.min(left, x); right = Math.max(right, x); }
  if (bottom < 0) throw new Error(`${part.name}：絵の部分が見つかりません。`);
  return { top, bottom, left, right };
}

/** 絵の範囲を scale 倍（元の何ピクセルを1ドットにするか）で縮め、白黒の点にする。幅は8の倍数にそろえ、左右の余りは白で埋めて中央に置く。 */
function render(image: Gray, part: Part, box: ReturnType<typeof bounds>, scale: number) {
  const at = (x: number, y: number) => image.light[y * image.width + x];
  const content = Math.min(part.width, Math.ceil((box.right - box.left + 1) / scale)), width = Math.ceil(content / 8) * 8, offset = Math.floor((width - content) / 2);
  const height = Math.max(1, Math.round((box.bottom - box.top + 1) / scale));
  // 縮める先の1ドットに入る元の点の明るさを平均する。
  const small = new Float64Array(width * height).fill(255);
  for (let y = 0; y < height; y++) for (let x = 0; x < content; x++) {
    const x0 = box.left + Math.floor(x * scale), x1 = Math.max(x0 + 1, box.left + Math.floor((x + 1) * scale)), y0 = box.top + Math.floor(y * scale), y1 = Math.max(y0 + 1, box.top + Math.floor((y + 1) * scale));
    let sum = 0, count = 0;
    for (let sy = y0; sy < Math.min(y1, image.height); sy++) for (let sx = x0; sx < Math.min(x1, image.width, box.right + 1); sx++) { sum += at(sx, sy); count++; }
    const average = count ? sum / count : 255;
    const value = part.gamma ? 255 * Math.pow(average / 255, part.gamma) : average;
    small[y * width + x + offset] = part.mode === "dither" && average >= TRIM ? 255 : value;
  }
  const bytesPerRow = width / 8, raster = Buffer.alloc(bytesPerRow * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, value = small[i];
    const black = part.mode === "threshold" ? value < THRESHOLD : value < 128;
    if (black) raster[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
    if (part.mode === "dither") {
      // Floyd–Steinberg：白黒にしたときの誤差を、右と下の点に配る。
      const error = value - (black ? 0 : 255);
      if (x + 1 < width) small[i + 1] += error * 7 / 16;
      if (y + 1 < height) {
        if (x > 0) small[i + width - 1] += error * 3 / 16;
        small[i + width] += error * 5 / 16;
        if (x + 1 < width) small[i + width + 1] += error * 1 / 16;
      }
    }
  }
  return { width, height, data: raster.toString("base64") };
}

const cache = new Map<string, Gray>();
for (const output of OUTPUTS) {
  const boxes = output.parts.map(part => {
    if (part.width % 8) throw new Error(`${part.name}：幅は8の倍数にしてください。`);
    if (!cache.has(part.source)) cache.set(part.source, decodePng(readFileSync(part.source)));
    return bounds(cache.get(part.source)!, part);
  });
  // 倍率：グループごとに、一番幅の広い絵が width に収まる倍率をそろえて使う。
  const scaleOf = (index: number) => {
    const part = output.parts[index], members = output.parts.map((p, i) => [p, boxes[i]] as const).filter(([p]) => part.group ? p.group === part.group : p === part);
    return Math.max(...members.map(([p, box]) => (box.right - box.left + 1) / p.width));
  };
  const images = output.parts.map((part, index) => {
    const image = render(cache.get(part.source)!, part, boxes[index], scaleOf(index));
    console.log(`${output.file}：${part.name} ${image.width}×${image.height} ドット`);
    return [part.name, image] as const;
  });
  const sources = [...new Set(output.parts.map(p => p.source))].join("・");
  const body = output.single ? JSON.stringify(images[0][1]) : `{\n${images.map(([name, image]) => `  ${name}: ${JSON.stringify(image)},`).join("\n")}\n}`;
  writeFileSync(output.file, `/**
 * ${output.comment}
 * ${sources} から scripts/receipt-images.ts で作成（手で編集しない）。1ドット1ビット・左から右・1が黒。
 */
export const ${output.exportName} = ${body};
`);
}
