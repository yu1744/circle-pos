import { z } from "zod";
import { staffTokenSchema } from "@/lib/staff/domain";

/**
 * クーポン。1枚ごとに推測されにくいコード（CPN-XXXX-XXXX-XXXX）を持ち、使い捨て。
 * レシートプリンタで QR 付きの券を印刷し、受付・会計で「番号札の QR → クーポンの QR」の順に読むと、その注文に割引を付ける。
 * 使用済み・期限切れは一覧で分けて残し（アーカイブ）、RETENTION_DAYS 日たったら Firestore の TTL（expireAt）で消える。
 */
export type Coupon = {
  id: string; type: "amount" | "percent" | "product";
  immediate?: boolean; productId?: string; productName?: string; value: number; note: string;
  /** 率のクーポンの最大割引額（円）。0 またはなしは上限なし。金額のクーポンには使わない。 */
  maxDiscount?: number;
  /** 最低購入金額（割引前の小計がこの額以上のときだけ使える）。0 またはなしは条件なし。 */
  minSubtotal?: number;
  /** 有効期限（日本時間の日付。その日の終わりまで使える）。 */
  validUntil: string;
  status: "active" | "used";
  issuedAt: number; issuedStaffName?: string;
  /** 購入時に自動で発券した注文。その注文の会計には使えない（次回以降のお買い上げ用）。 */
  issuedOrderId?: string;
  usedAt?: number | null; orderId?: string | null; callNumber?: string | null; usedStaffName?: string | null;
};
export const COUPON_RETENTION_DAYS = 30;
export const COUPON_MAX_COUNT = 100;
/** 読み間違えやすい文字（0/O・1/I/L）を除いた英大文字と数字。 */
export const COUPON_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export const couponIssueSchema = z.object({
  staffToken: staffTokenSchema,
  type: z.enum(["amount", "percent"]),
  value: z.number().int().min(1).max(100_000),
  count: z.number().int().min(1).max(COUPON_MAX_COUNT),
  validUntil: z.iso.date(),
  note: z.string().trim().max(40),
  minSubtotal: z.number().int().min(0).max(1_000_000).default(0),
  maxDiscount: z.number().int().min(0).max(1_000_000).default(0),
}).refine(v => v.type === "amount" || v.value <= 100, { message: "割引率は100%以下で入力してください。" })
  // 最大割引額は率のクーポンだけに使う（金額のクーポンは額そのものが上限）。
  .transform(v => v.type === "amount" ? { ...v, maxDiscount: 0 } : v);

/** ランダムなバイト列からコードを作る（CPN-XXXX-XXXX-XXXX）。 */
export function couponCode(bytes: Uint8Array) {
  const chars = [...bytes.slice(0, 12)].map(b => COUPON_ALPHABET[b % COUPON_ALPHABET.length]).join("");
  return `CPN-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}
/** QR リーダーで読んだ文字からクーポンのコードを取り出す（大文字にそろえる）。クーポンでなければ null。 */
export function couponCodeFromQr(text: string) {
  const match = text.trim().toUpperCase().match(/CPN-?([A-Z0-9]{4})-?([A-Z0-9]{4})-?([A-Z0-9]{4})$/);
  return match ? `CPN-${match[1]}-${match[2]}-${match[3]}` : null;
}
/** クーポンの対象外の商品があるときに、券に添える文。 */
export const COUPON_EXCLUDED_NOTE = "一部、クーポンの対象外の商品があります";
/** 券に印刷する条件（最低購入金額・対象外の商品）。何もなければ空。 */
export const couponPrintCondition = (coupon: Pick<Coupon, "minSubtotal">, hasExcluded: boolean) => [couponCondition(coupon), hasExcluded ? COUPON_EXCLUDED_NOTE : ""].filter(Boolean).join("\n");
/** 最低購入金額の条件の文。条件がなければ空。 */
export const couponCondition = (coupon: Pick<Coupon, "minSubtotal">) => coupon.minSubtotal ? `¥${coupon.minSubtotal.toLocaleString("ja-JP")}以上のお買い上げで使えます` : "";
export const couponLabel = (coupon: Pick<Coupon, "type" | "value" | "maxDiscount"> & Pick<Partial<Coupon>, "productName">) => coupon.type === "product" ? `${coupon.productName || "指定商品"}1点無料` : coupon.type === "amount" ? `¥${coupon.value.toLocaleString("ja-JP")}引き`
  : `${coupon.value}%引き${coupon.maxDiscount ? `（最大¥${coupon.maxDiscount.toLocaleString("ja-JP")}）` : ""}`;
/**
 * クーポンの割引額。eligible はクーポンの対象の品目の合計（対象外の商品を除いた割引前の金額）。
 * 金額は対象の合計まで、率は1円未満を切り捨て、最大割引額があればそこまで。
 */
export function couponDiscount(eligible: number, coupon: Pick<Coupon, "type" | "value" | "maxDiscount">) {
  if (eligible <= 0 || coupon.type === "product") return 0;
  if (coupon.type === "amount") return Math.min(coupon.value, eligible);
  const amount = Math.floor(eligible * coupon.value / 100);
  return coupon.maxDiscount ? Math.min(amount, coupon.maxDiscount) : amount;
}
/** 有効期限の日の終わり（日本時間）。 */
export const couponDeadline = (validUntil: string) => Date.parse(`${validUntil}T00:00:00+09:00`) + 86_400_000;
export function couponState(coupon: Pick<Coupon, "status" | "validUntil">, now: number): "active" | "used" | "expired" {
  if (coupon.status === "used") return "used";
  return now >= couponDeadline(coupon.validUntil) ? "expired" : "active";
}
/** 自動で消す日時（Firestore の TTL）。使用済みは使った日から、未使用は有効期限から RETENTION_DAYS 日後。 */
export function couponExpireAt(coupon: Pick<Coupon, "validUntil">, usedAt?: number | null) {
  return new Date((usedAt ?? couponDeadline(coupon.validUntil)) + COUPON_RETENTION_DAYS * 86_400_000);
}
