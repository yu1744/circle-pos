import { z } from "zod";

/** 商品画像のURL。アップロードした画像は `/api/product-images/{商品ID}?v={保存した時刻}` で配る（版ごとにURLが変わるので、長くキャッシュできる）。 */
export const productImageUrl = (productId: string, version: number) => `/api/product-images/${productId}?v=${version}`;
/** 項目の形が正しくなくても refine は呼ばれるので、URL として読めない値は false にする。 */
const httpsUrl = (value: string) => { try { return new URL(value).protocol === "https:"; } catch { return false; } };
const productImagePath = /^\/api\/product-images\/[a-zA-Z0-9_-]{1,128}\?v=\d{1,16}$/;

export const productSchema = z.object({
  name: z.string().trim().min(1).max(100),
  price: z.number().int().min(1).max(100_000),
  category: z.string().trim().max(50),
  /** 空欄・アップロードした画像のURL・以前からの HTTPS の画像URL のどれか。 */
  imageUrl: z.union([z.literal(""), z.string().regex(productImagePath), z.url().max(2048).refine(httpsUrl)]),
  sortOrder: z.number().int().min(0).max(100_000),
  isAvailable: z.boolean(),
  isHidden: z.boolean(),
  revision: z.number().int().min(0),
  taxRate: z.union([z.literal(8), z.literal(10)]).optional(),
  /** クーポンの割引の対象外。 */
  couponExcluded: z.boolean().optional(),
  requiresCooking: z.boolean().optional(),
  options: z.array(z.object({ id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/), name: z.string().trim().min(1).max(40), price: z.number().int().min(0).max(100_000) }).strict()).max(10)
    .refine(options => new Set(options.map(option => option.id)).size === options.length, "オプションが重複しています。").optional(),
  /** セール価格（税込）。元の価格（price）は変えずに、この価格で売る。null はセールなし。 */
  salePrice: z.number().int().min(1).max(100_000).nullable().optional(),
  /** 残数。null は数の制限なし。 */
  stock: z.number().int().min(0).max(100_000).nullable().optional(),
  /** 編集画面を開いたときの残数。stock と同じなら残数は書き換えない（その間の注文で減った分を戻さないため）。 */
  stockBase: z.number().int().min(0).max(100_000).nullable().optional(),
}).strict().refine(p => p.salePrice === null || p.salePrice === undefined || p.salePrice < p.price, { message: "セール価格は元の価格より安くしてください。", path: ["salePrice"] });
/** 残数が0の商品は、販売状態にかかわらず売り切れとして扱う。 */
export const soldOut = (product: { isAvailable: boolean; stock?: number | null }) => !product.isAvailable || product.stock === 0;

/**
 * 今のセール価格。セールでなければ null。元の価格以上・整数でない値は、セールとして扱わない（元の価格で売る）。
 * 注文の価格を決めるサーバーと、価格を見せる画面の両方がこれを使い、見せた価格と請求する価格をそろえる。
 */
export function salePriceOf(product: { price: number; salePrice?: number | null }) {
  const sale = product.salePrice;
  return typeof sale === "number" && Number.isSafeInteger(sale) && sale >= 1 && sale < product.price ? sale : null;
}
/** 1点あたりに請求する価格（セール中ならセール価格）。 */
export const unitPrice = (product: { price: number; salePrice?: number | null }) => salePriceOf(product) ?? product.price;

/** 商品画像の形式。どの端末でも表示でき、写真を小さくできる WebP を基本にし、WebP に変換できないブラウザでは JPEG にする。 */
export const PRODUCT_IMAGE_TYPES = ["image/webp", "image/jpeg"] as const;
export type ProductImageType = (typeof PRODUCT_IMAGE_TYPES)[number];
/** 画像の長い辺の上限（px）。商品カードに出すには十分で、送る量を抑えられる大きさ。 */
export const PRODUCT_IMAGE_SIZE = 640;
/** 保存する画像の大きさの上限（バイト）。注文画面で読み込みが重くならず、Firestore の1件の上限（1MiB）にも十分収まる。 */
export const PRODUCT_IMAGE_MAX_BYTES = 280_000;
/** 画像のアップロードのリクエストの上限（文字数）。base64 で 4/3 倍になった画像に、担当者のトークンなどを足しても収まる大きさ。 */
export const PRODUCT_IMAGE_REQUEST_MAX = 400_000;
/**
 * 端末で画像を縮めるときに試す、長い辺と画質の順番。上限に収まるまで、まず画質を、次に大きさを下げていく。
 * 写真でもふつうは最初の 640px・0.8 で収まり、細かい写真ほど後ろに進む。
 */
export const PRODUCT_IMAGE_STEPS: { size: number; quality: number }[] = [
  { size: PRODUCT_IMAGE_SIZE, quality: 0.8 }, { size: PRODUCT_IMAGE_SIZE, quality: 0.65 }, { size: PRODUCT_IMAGE_SIZE, quality: 0.5 },
  { size: 480, quality: 0.7 }, { size: 480, quality: 0.5 }, { size: 360, quality: 0.6 }, { size: 360, quality: 0.45 }, { size: 240, quality: 0.5 },
];
/** 縦横比を保ったまま、長い辺を size 以下にした大きさ（小さい画像は拡大しない）。 */
export function fitSize(width: number, height: number, size: number) {
  const scale = Math.min(1, size / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
/** base64 の文字列を、元のバイト列に戻す。 */
export function decodeBase64(data: string) {
  const text = atob(data);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}
/** バイト列の先頭が、名乗った形式（WebP・JPEG）の画像の印と合うか。違う中身のファイルを画像として配らないため。 */
export function imageSignatureOk(contentType: ProductImageType, bytes: Uint8Array) {
  if (contentType === "image/jpeg") return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  return bytes.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
}
/** アップロードする画像。base64 の形・大きさ・中身の形式をサーバーで確かめる。 */
export const productImageSchema = z.object({
  contentType: z.enum(PRODUCT_IMAGE_TYPES),
  data: z.string().min(16).max(Math.ceil(PRODUCT_IMAGE_MAX_BYTES / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/).refine(value => value.length % 4 === 0),
}).strict().refine(image => {
  // 項目の形が正しくなくてもここは呼ばれるので、読めない base64 は false にする。
  try { const bytes = decodeBase64(image.data); return bytes.length <= PRODUCT_IMAGE_MAX_BYTES && imageSignatureOk(image.contentType, bytes); } catch { return false; }
}, "画像の形式が正しくありません。");

/** 残数の上限（打ち間違いで桁の多い数を入れないため）。 */
export const STOCK_MAX = 100_000;
/** 残数の変更。add は今の残数に足す（マイナスで減らす。0未満にはしない）、set は指定した数にする、unlimited は数の制限をなくす。 */
export const stockChangeSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("add"), amount: z.number().int().min(-STOCK_MAX).max(STOCK_MAX).refine(v => v !== 0, "0 は足せません。") }),
  z.object({ mode: z.literal("set"), amount: z.number().int().min(0).max(STOCK_MAX) }),
  z.object({ mode: z.literal("unlimited") }),
]);
export type StockChange = z.infer<typeof stockChangeSchema>;
/** 変更後の残数（null は制限なし）。制限なしの商品に足し引きはできない（先に数を入れる）。 */
export function nextStock(current: number | null | undefined, change: StockChange): number | null {
  if (change.mode === "unlimited") return null;
  if (change.mode === "set") return change.amount;
  if (typeof current !== "number") throw new Error("残数の制限がない商品です。先に「残数を入れる」で数を入れてください。");
  return Math.min(STOCK_MAX, Math.max(0, current + change.amount));
}
