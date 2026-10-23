import { z } from "zod";
import { staffTokenSchema } from "@/lib/staff/domain";
import type { OrderItem, Product } from "@/types/order";
import { cartLineKey, type CartLine } from "@/lib/products/options";
import { priceCart } from "./domain";

/**
 * 受付・会計での注文の編集（未会計の注文の品目の数量を変える・消す・足す）。
 * もとからある品目は注文したときの価格のまま、足す品目は今の価格（priceCart）で決める。
 * 残数のある商品は、増えた分を減らし、減った分を戻す（足りなければ編集しない）。
 */
export const MAX_QUANTITY = 20;
export const orderEditSchema = z.object({
  staffToken: staffTokenSchema,
  items: z.array(z.object({ productId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/), optionId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).optional(), quantity: z.number().int().min(1).max(MAX_QUANTITY) }).strict()).min(1, "品目を1つ以上残してください。全部取り消すときは「キャンセル」を使ってください。").max(50),
}).strict().refine(v => new Set(v.items.map(cartLineKey)).size === v.items.length, { message: "同じ商品が2回入っています。" });
export type OrderEditInput = z.infer<typeof orderEditSchema>;

export type EditPlan = {
  items: OrderItem[];
  /** 商品ごとの残数の増減（マイナスは減らす）。 */
  stock: Map<string, number>;
  /** 調理する品目が増えたか（調理完了の注文なら、調理待ちに戻す）。 */
  increased: boolean;
  changed: boolean;
};

export function planOrderEdit(current: OrderItem[], requested: (CartLine & { quantity: number })[], products: Product[]): EditPlan {
  const before = new Map(current.map(item => [cartLineKey(item), item]));
  const previousQuantity = (id: string) => current.filter(item => item.productId === id).reduce((sum, item) => sum + item.quantity, 0);
  const requestedQuantity = (id: string) => requested.filter(item => item.productId === id).reduce((sum, item) => sum + item.quantity, 0);
  const added = requested.filter(item => !before.has(cartLineKey(item)));
  const available = products.map(product => ({ ...product, ...(typeof product.stock === "number" ? { stock: product.stock + previousQuantity(product.id) } : {}) }));
  const priced = new Map(priceCart(added, available).map(item => [cartLineKey(item), item]));
  const stock = new Map<string, number>();
  for (const product of products) if (typeof product.stock === "number") {
    const delta = previousQuantity(product.id) - requestedQuantity(product.id);
    if (product.stock + delta < 0) throw new Error(`「${product.name}」は残り${product.stock}個のため、数量を増やせません。`);
    if (delta) stock.set(product.id, delta);
  }
  let increased = false;
  const items = requested.map(item => {
    const existing = before.get(cartLineKey(item));
    const product = products.find(product => product.id === item.productId);
    if (item.quantity > (existing?.quantity ?? 0) && product?.requiresCooking !== false) increased = true;
    const { discountExcluded: _, ...base } = existing ?? priced.get(cartLineKey(item))!;
    return { ...base, quantity: item.quantity };
  });
  const changed = items.length !== current.length || items.some(item => before.get(cartLineKey(item))?.quantity !== item.quantity);
  return { items, stock, increased, changed };
}
