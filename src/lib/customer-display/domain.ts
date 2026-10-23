import { z } from "zod";
import { subtotalOf } from "@/lib/orders/tax";
import type { Order } from "@/types/order";

/**
 * お客様表示（/customer-display）。受付・会計で選んでいる注文を、お客様に向けた別の端末（余ったスマホ・タブレット）に出す。
 * 受付・会計が customerDisplays/{表示ID} に書き、お客様表示が購読する。
 * お客様に見せてよいものだけを持つ（注文ID・担当者・割引の理由・クーポンのコードなどは入れない）。
 * - idle: 注文を選んでいない（「いらっしゃいませ」）
 * - order: お会計中。現金の入力中はお預かり・お釣りも出す
 * - paid: 会計が済んだ（「ありがとうございました」をしばらく出してから idle に戻す）
 */
export type CustomerDisplayItem = { name: string; quantity: number; amount: number };
export type CustomerDisplayView =
  | { phase: "idle" }
  | { phase: "order" | "paid"; callNumber: string; items: CustomerDisplayItem[]; subtotal: number; discount: number; total: number; received: number | null; change: number | null };
/** Firestore に置く形（サーバーが書いた時刻付き）。 */
export type CustomerDisplayState = CustomerDisplayView & { updatedAt: number };

/** 何台かの受付・会計があるときに、どのお客様表示に出すかを分ける ID。ふつうは main のまま使う。 */
export const DEFAULT_DISPLAY_ID = "main";
export const displayIdSchema = z.string().regex(/^[a-z0-9-]{1,20}$/);
/** 受付・会計で「お客様表示に送らない」ときの値（?display=off）。 */
export const DISPLAY_OFF = "off";
/** 会計のあと「ありがとうございました」を出しておく時間。 */
export const THANKS_MS = 8_000;
/** 受付・会計を閉じたまま（片付けずに）残った表示を出し続けないよう、この時間より古い表示は「いらっしゃいませ」に戻す。 */
export const STALE_MS = 15 * 60_000;
/** 表示する品目の数の上限（注文の上限と同じ）。画面に入りきらない分は「ほか n 品」にまとめる。 */
export const MAX_ITEMS = 30;

const yenAmount = z.number().int().min(0).max(10_000_000);
export const customerDisplayViewSchema = z.discriminatedUnion("phase", [
  z.object({ phase: z.literal("idle") }).strict(),
  z.object({
    phase: z.enum(["order", "paid"]),
    callNumber: z.string().min(1).max(16),
    items: z.array(z.object({ name: z.string().min(1).max(60), quantity: z.number().int().min(1).max(99), amount: yenAmount }).strict()).max(MAX_ITEMS),
    subtotal: yenAmount, discount: yenAmount, total: yenAmount,
    received: yenAmount.nullable(), change: yenAmount.nullable(),
  }).strict(),
]);
export const publishCustomerDisplaySchema = z.object({ displayId: displayIdSchema, view: customerDisplayViewSchema }).strict();

/**
 * 受付・会計の今の状態から、お客様に見せる内容を作る。
 * cash は現金のダイアログに入れたお預かり金額（ダイアログを閉じているときは null）。
 * 会計済みのお預かりは、サーバーに記録した額（cashReceived）を使う（ダイアログはすぐ閉じるため）。
 * 受け渡し済み・キャンセル・取消済みの注文は、お客様に見せるものがないので idle にする。
 */
export function customerViewOf(order: Order | null | undefined, cash: string | null): CustomerDisplayView {
  if (!order || order.fulfillmentStatus !== "pending") return { phase: "idle" };
  if (order.paymentStatus !== "unpaid" && order.paymentStatus !== "processing" && order.paymentStatus !== "paid") return { phase: "idle" };
  const items = order.items.slice(0, MAX_ITEMS).map(i => ({ name: i.name.slice(0, 60), quantity: i.quantity, amount: i.price * i.quantity }));
  const subtotal = order.subtotal ?? subtotalOf(order.items);
  const discount = Math.max(0, order.discountAmount ?? 0);
  const total = order.totalAmount;
  if (order.paymentStatus === "paid") {
    const received = order.paymentMethod === "cash" && typeof order.cashReceived === "number" && order.cashReceived >= total ? order.cashReceived : null;
    return { phase: "paid", callNumber: order.callNumber, items, subtotal, discount, total, received, change: received === null ? null : received - total };
  }
  const typed = order.paymentStatus === "unpaid" && cash && /^\d{1,7}$/.test(cash) ? Number(cash) : null;
  const received = typed !== null && typed > 0 ? typed : null;
  return { phase: "order", callNumber: order.callNumber, items, subtotal, discount, total, received, change: received !== null && received >= total ? received - total : null };
}

/** 同じ内容なら送り直さないための比較用の文字列。 */
export const viewKey = (view: CustomerDisplayView) => JSON.stringify(view);

/**
 * お客様表示に今出すもの。paidSince はこの端末で会計済みを受け取った時刻（端末どうしの時計のずれに左右されないよう、受け取った側で数える）。
 * 会計済みは THANKS_MS だけ「ありがとうございました」を出し、そのあとは（受け渡しを待つ間も）「いらっしゃいませ」に戻す。
 */
export function screenOf(state: CustomerDisplayState | null, now: number, paidSince: number | null): "idle" | "order" | "thanks" {
  if (!state || state.phase === "idle") return "idle";
  if (now - state.updatedAt > STALE_MS) return "idle";
  if (state.phase === "order") return "order";
  return paidSince !== null && now - paidSince < THANKS_MS ? "thanks" : "idle";
}

/** Firestore の値から読み取る（形が違うときは表示しない）。 */
export function customerDisplayOf(data: Record<string, unknown> | undefined): CustomerDisplayState | null {
  if (!data || typeof data.updatedAt !== "number") return null;
  const { updatedAt, ...rest } = data;
  const parsed = customerDisplayViewSchema.safeParse(rest);
  return parsed.success ? { ...parsed.data, updatedAt } : null;
}
