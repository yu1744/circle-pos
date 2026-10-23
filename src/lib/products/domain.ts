import { z } from "zod";

export const productSchema = z.object({
  name: z.string().trim().min(1).max(100),
  price: z.number().int().min(1).max(100_000),
  category: z.string().trim().max(50),
  imageUrl: z.union([z.literal(""), z.url().max(2048).refine(value => new URL(value).protocol === "https:")]),
  sortOrder: z.number().int().min(0).max(100_000),
  isAvailable: z.boolean(),
  isHidden: z.boolean(),
  revision: z.number().int().min(0),
  taxRate: z.union([z.literal(8), z.literal(10)]).optional(),
  /** クーポンの割引の対象外。 */
  couponExcluded: z.boolean().optional(),
  /** 残数。null は数の制限なし。 */
  stock: z.number().int().min(0).max(100_000).nullable().optional(),
  /** 編集画面を開いたときの残数。stock と同じなら残数は書き換えない（その間の注文で減った分を戻さないため）。 */
  stockBase: z.number().int().min(0).max(100_000).nullable().optional(),
}).strict();
/** 残数が0の商品は、販売状態にかかわらず売り切れとして扱う。 */
export const soldOut = (product: { isAvailable: boolean; stock?: number | null }) => !product.isAvailable || product.stock === 0;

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
