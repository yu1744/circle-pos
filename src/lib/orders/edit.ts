import { z } from "zod";
import { staffTokenSchema } from "@/lib/staff/domain";
import type { OrderItem, Product } from "@/types/order";
import { priceCart } from "./domain";

/**
 * 受付・会計での注文の編集（未会計の注文の品目の数量を変える・消す・足す）。
 * もとからある品目は注文したときの価格のまま、足す品目は今の価格（priceCart）で決める。
 * 残数のある商品は、増えた分を減らし、減った分を戻す（足りなければ編集しない）。
 */
export const MAX_QUANTITY = 20;
export const orderEditSchema = z.object({
  staffToken: staffTokenSchema,
  items: z.array(z.object({ productId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/), quantity: z.number().int().min(1).max(MAX_QUANTITY) }).strict()).min(1, "品目を1つ以上残してください。全部取り消すときは「キャンセル」を使ってください。").max(50),
}).strict().refine(v => new Set(v.items.map(i => i.productId)).size === v.items.length, { message: "同じ商品が2回入っています。" });
export type OrderEditInput = z.infer<typeof orderEditSchema>;

export type EditPlan = {
  items: OrderItem[];
  /** 商品ごとの残数の増減（マイナスは減らす）。 */
  stock: Map<string, number>;
  /** 調理する品目が増えたか（調理完了の注文なら、調理待ちに戻す）。 */
  increased: boolean;
  changed: boolean;
};

export function planOrderEdit(current: OrderItem[], requested: { productId: string; quantity: number }[], products: Product[]): EditPlan {
  const before = new Map(current.map(i => [i.productId, i]));
  const added = requested.filter(r => !before.has(r.productId));
  // 足す品目は、販売中か・残数があるかも priceCart で確かめる。
  const priced = new Map(priceCart(added, products).map(i => [i.productId, i]));
  const stock = new Map<string, number>();
  let increased = false;
  const items = requested.map(r => {
    const existing = before.get(r.productId);
    const delta = r.quantity - (existing?.quantity ?? 0);
    if (delta > 0) increased = true;
    const product = products.find(p => p.id === r.productId);
    if (existing && delta > 0 && typeof product?.stock === "number" && product.stock < delta) throw new Error(`「${existing.name}」は残り${product.stock}個のため、${delta}個は増やせません。`);
    if (delta !== 0 && typeof product?.stock === "number") stock.set(r.productId, -delta);
    // クーポンの対象外の印は、割引を外すので付けない。
    const { discountExcluded: _, ...base } = existing ?? priced.get(r.productId)!;
    return { ...base, quantity: r.quantity };
  });
  // 消した品目の分は戻す。
  for (const item of current) if (!requested.some(r => r.productId === item.productId)) {
    const product = products.find(p => p.id === item.productId);
    if (typeof product?.stock === "number") stock.set(item.productId, item.quantity);
  }
  const changed = items.length !== current.length || items.some(i => before.get(i.productId)?.quantity !== i.quantity);
  return { items, stock, increased, changed };
}
