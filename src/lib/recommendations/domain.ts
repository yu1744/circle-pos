import { z } from "zod";
import type { Product } from "@/types/order";
import { soldOut } from "../products/domain";
export const recommendationRulesSchema = z.array(z.object({
  from: z.string().trim().min(1).max(40), to: z.string().trim().min(1).max(40),
}).strict().refine(rule => rule.from !== rule.to, "異なるカテゴリを選んでください。")).max(20)
  .refine(rules => new Set(rules.map(rule => JSON.stringify([rule.from, rule.to]))).size === rules.length, "同じ組み合わせが重複しています。");
export type RecommendationRule = z.infer<typeof recommendationRulesSchema>[number];
export const categoryOf = (product: Product) => product.category || "未分類";
/** カートにあるカテゴリを起点に、まだ選んでいないカテゴリを案内する。連鎖は追加後の次の確認で行う。 */
export function recommendedProducts(products: Product[], selectedIds: string[], rules: RecommendationRule[]): Product[] {
  const selected = new Set(selectedIds);
  const categories = new Set(products.filter(product => selected.has(product.id)).map(categoryOf));
  const targets = new Set(rules.filter(rule => categories.has(rule.from) && !categories.has(rule.to)).map(rule => rule.to));
  return products.filter(product => targets.has(categoryOf(product)) && !selected.has(product.id) && !product.isHidden && !soldOut(product))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "ja") || a.id.localeCompare(b.id)).slice(0, 3);
}
