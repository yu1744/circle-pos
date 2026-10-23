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

/**
 * 内税（inclusive）：商品の価格は税込。合計は小計−割引で、消費税は合計の中に含まれる。
 * 外税（exclusive）：商品の価格は税抜。税率ごとに（対象額−割引）×税率を求めて1円未満を切り捨て、合計に足す。
 * 店舗情報で切り替え、注文には受けたときの方式を残す（あとで切り替えても、前の注文の金額は変わらない）。
 */
export type TaxMode = "inclusive" | "exclusive";
export const taxModeOf = (value: unknown): TaxMode => value === "exclusive" ? "exclusive" : "inclusive";

/**
 * 税率ごとの対象額（税込・割引後）と、その中の消費税額（切り捨て）。外税では、税抜の対象額に税を足したものを対象額（税込）にする。
 * どちらの方式でも amount は税込、tax は消費税額なので、売上・精算の集計はそのまま足せる。
 */
export function taxBreakdown(items: OrderItem[], discount = 0, mode: TaxMode = "inclusive") {
  return allocateDiscount(items, discount).map(g => {
    const base = g.gross - g.discount;
    if (mode === "exclusive") { const tax = Math.floor(base * g.rate / 100); return { rate: g.rate, amount: base + tax, tax }; }
    return { rate: g.rate, amount: base, tax: Math.floor(base * g.rate / (100 + g.rate)) };
  });
}

/** 注文の金額（小計・消費税・合計）。小計は品目の価格の合計（外税では税抜）、合計はお客様が払う額（税込）。 */
export function orderAmounts(items: OrderItem[], discount = 0, mode: TaxMode = "inclusive") {
  const subtotal = subtotalOf(items);
  const taxes = taxBreakdown(items, discount, mode);
  const tax = taxes.reduce((sum, t) => sum + t.tax, 0);
  return { subtotal, taxes, tax, total: mode === "exclusive" ? subtotal - discount + tax : subtotal - discount };
}

/** 外税の商品を、税込でいくらに見せるか（1点・1円未満切り捨て）。内税ならそのまま。注文の合計は orderAmounts で計算する。 */
export const displayPrice = (price: number, rate: TaxRate, mode: TaxMode) => mode === "exclusive" ? Math.floor(price * (100 + rate) / 100) : price;

/** 割引額を決める。金額は円、率は%（1円未満切り捨て）。小計を超えない。 */
export function discountAmount(subtotal: number, input: { type: "amount" | "percent"; value: number }) {
  const value = input.type === "amount" ? input.value : Math.floor(subtotal * input.value / 100);
  return Math.max(0, Math.min(subtotal, value));
}
