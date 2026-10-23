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
