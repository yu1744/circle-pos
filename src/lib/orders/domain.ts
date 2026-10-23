import { z } from "zod";
import type { Order, OrderItem, Product } from "@/types/order";
import { rateOf } from "./tax";
import { salePriceOf } from "@/lib/products/domain";
import { cartLineKey, type CartLine } from "@/lib/products/options";

export const idSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
export const cartSchema = z.object({
  requestId: z.uuid(),
  items: z.array(z.object({ productId: idSchema, optionId: idSchema.optional(), quantity: z.number().int().min(1).max(20) })).min(1).max(30),
});
export function priceCart(items: (CartLine & {quantity: number})[], products: Product[]): OrderItem[] {
  if (new Set(items.map(cartLineKey)).size !== items.length) throw new Error("商品が重複しています。");
  const quantities = new Map<string, number>();
  for (const item of items) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  return items.map(item => {
    const product = products.find(p => p.id === item.productId);
    if (!product?.isAvailable || product.isHidden) throw new Error("販売を終了した商品があります。カートを確認してください。");
    if (typeof product.stock === "number" && product.stock < quantities.get(item.productId)!) throw new Error(product.stock === 0 ? `「${product.name}」は売り切れました。カートを確認してください。` : `「${product.name}」は残り${product.stock}個です。数量を減らしてください。`);
    const option = item.optionId ? product.options?.find(option => option.id === item.optionId) : undefined;
    if (item.optionId && !option) throw new Error("選択したオプションが変更されています。商品を選び直してください。");
    const extra = option?.price ?? 0;
    if (!Number.isSafeInteger(extra) || extra < 0 || extra > 100_000) throw new Error("オプション価格が不正です。");
    if (!Number.isSafeInteger(product.price) || product.price < 1 || product.price > 100_000) throw new Error("商品価格が不正です。");
    // セール中はセール価格で受け、元の価格を listPrice に残す（レシート・売上で元の価格を見せられるように）。
    const sale = salePriceOf(product);
    return { ...item, name: option ? `${product.name}（${option.name}）` : product.name, price: (sale ?? product.price) + extra, taxRate: rateOf(product), ...(sale === null ? {} : { listPrice: product.price + extra }) };
  });
}
export function businessDate(now: Date) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export function callNumber(sequence: number) { return `A-${String(sequence).padStart(2, "0")}`; }
/** 注文した商品のマスターで判定する。未設定の商品は従来どおり調理待ちにする。 */
export function initialKitchenState(products: Pick<Product, "requiresCooking">[], now: number): Pick<Order, "kitchenStatus" | "readyAt"> {
  return products.length > 0 && products.every(product => product.requiresCooking === false)
    ? { kitchenStatus: "ready", readyAt: now }
    : { kitchenStatus: "queued", readyAt: null };
}
export function assertAction(order: Pick<Order, "kitchenStatus" | "paymentStatus" | "fulfillmentStatus">, action: "ready" | "undo-ready" | "cancel" | "cash-payment" | "complete" | "square") {
  if (order.fulfillmentStatus === "cancelled") throw new Error("この注文はキャンセル済みです。");
  if (order.fulfillmentStatus === "completed") throw new Error("この注文は受け渡し済みです。");
  if (action === "ready" || action === "undo-ready") return;
  if (action === "complete") {
    if (order.kitchenStatus !== "ready") throw new Error("調理完了後に操作してください。");
    if (order.paymentStatus !== "paid") throw new Error("会計完了後に手渡しを確定してください。");
  } else if (order.paymentStatus !== "unpaid") throw new Error("会計済み、またはSquareの結果確認待ちです。");
}
