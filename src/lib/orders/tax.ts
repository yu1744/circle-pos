import type { OrderItem } from "@/types/order";

/** 消費税率。8 は軽減税率（持ち帰りの飲食料品など）、10 は標準税率。 */
export type TaxRate = 8 | 10;
export const TAX_RATES: TaxRate[] = [8, 10];
/** 税率を登録する前の商品・注文は、軽減税率（持ち帰りの飲食料品）として扱う。 */
export const DEFAULT_TAX_RATE: TaxRate = 8;
export const rateOf = (item: { taxRate?: number }): TaxRate => item.taxRate === 10 ? 10 : DEFAULT_TAX_RATE;

export const subtotalOf = (items: OrderItem[]) => items.reduce((sum, item) => sum + item.price * item.quantity, 0);

/**
 * 割引を税率ごとの金額に比例して配分する。端数は金額の大きい税率から1円ずつ寄せ、合計を割引額に一致させる。
 * クーポンの対象外の品目（discountExcluded）には配分しない（対象の品目がないときは全体に配分する）。返す金額は税込。
 */
export function allocateDiscount(items: OrderItem[], discount: number) {
  const gross = new Map<TaxRate, number>(), base = new Map<TaxRate, number>();
  const eligible = items.some(item => !item.discountExcluded) ? items.filter(item => !item.discountExcluded) : items;
  for (const item of items) gross.set(rateOf(item), (gross.get(rateOf(item)) ?? 0) + item.price * item.quantity);
  for (const item of eligible) base.set(rateOf(item), (base.get(rateOf(item)) ?? 0) + item.price * item.quantity);
  const total = [...base.values()].reduce((a, b) => a + b, 0);
  const groups = [...gross.entries()].map(([rate, amount]) => ({ rate, gross: amount, base: base.get(rate) ?? 0, discount: total ? Math.floor(discount * (base.get(rate) ?? 0) / total) : 0 }));
  let rest = discount - groups.reduce((sum, g) => sum + g.discount, 0);
  for (const group of [...groups].sort((a, b) => b.base - a.base || b.rate - a.rate)) { if (rest <= 0) break; if (group.base === 0) continue; group.discount++; rest--; }
  return groups.sort((a, b) => a.rate - b.rate).map(({ rate, gross, discount }) => ({ rate, gross, discount }));
}

/** 税率ごとの対象額（税込・割引後）と、その中の消費税額（切り捨て）。 */
export function taxBreakdown(items: OrderItem[], discount = 0) {
  return allocateDiscount(items, discount).map(g => {
    const amount = g.gross - g.discount;
    return { rate: g.rate, amount, tax: Math.floor(amount * g.rate / (100 + g.rate)) };
  });
}

/** 割引額を決める。金額は円、率は%（1円未満切り捨て）。小計を超えない。 */
export function discountAmount(subtotal: number, input: { type: "amount" | "percent"; value: number }) {
  const value = input.type === "amount" ? input.value : Math.floor(subtotal * input.value / 100);
  return Math.max(0, Math.min(subtotal, value));
}
