import { test } from "node:test";
import assert from "node:assert/strict";
import { recommendationRulesSchema, recommendedProducts } from "../src/lib/recommendations/domain";
import type { Product } from "../src/types/order";
const make = (id: string, category: string, changes: Partial<Product> = {}): Product => ({ id, name: id, category, price: 400, isAvailable: true, sortOrder: 0, ...changes });
const rules = [{ from: "フード", to: "ドリンク" }, { from: "ドリンク", to: "お菓子" }];
test("選んだカテゴリからおすすめし、追加前に連鎖せず、売り切れ・非表示を除いて最大3品にする", () => {
  const products = [make("food", "フード"), make("drink3", "ドリンク", { sortOrder: 3 }), make("drink1", "ドリンク", { sortOrder: 1 }), make("out", "ドリンク", { stock: 0 }), make("hidden", "ドリンク", { isHidden: true }), make("unavailable", "ドリンク", { isAvailable: false }), make("drink2", "ドリンク", { sortOrder: 2 }), make("drink4", "ドリンク", { sortOrder: 4 }), make("snack", "お菓子")];
  assert.deepEqual(recommendedProducts(products, ["food"], rules).map(p => p.id), ["drink1", "drink2", "drink3"]);
  assert.deepEqual(recommendedProducts(products, ["food", "drink1"], rules).map(p => p.id), ["snack", "drink2", "drink3"]);
  assert.deepEqual(recommendedProducts(products, [], rules), []);
  assert.deepEqual(recommendedProducts(products, ["food"], []), []);
});
test("未分類も条件に使え、複数条件で同じカテゴリを指定しても商品は重複しない", () => {
  const products = [make("food", ""), make("drink", "ドリンク"), make("snack", "お菓子")];
  assert.deepEqual(recommendedProducts(products, ["food", "snack"], [{ from: "未分類", to: "ドリンク" }, { from: "お菓子", to: "ドリンク" }]).map(p => p.id), ["drink"]);
});
test("条件は20件までで、空欄・同カテゴリ・重複・余分な項目を拒否する", () => {
  assert.equal(recommendationRulesSchema.safeParse(rules).success, true);
  assert.equal(recommendationRulesSchema.safeParse([]).success, true);
  for (const input of [[{ from: "", to: "A" }], [{ from: "A", to: "A" }], [rules[0], rules[0]], [{ from: "A", to: "B", extra: true }], Array.from({ length: 21 }, (_, i) => ({ from: String(i), to: "B" }))]) assert.equal(recommendationRulesSchema.safeParse(input).success, false);
});

test("他カテゴリやおすすめ先カテゴリの商品が含まれていても、条件カテゴリがあれば残りをおすすめする", () => {
  const products = [make("food", "フード"), make("drink1", "ドリンク"), make("drink2", "ドリンク"), make("other", "別カテゴリ")];
  for (const selected of [["food", "other"], ["food", "drink1"], ["food", "drink1", "other"]]) {
    const ids = recommendedProducts(products, selected, [rules[0]]).map(p => p.id);
    assert.ok(ids.includes("drink2"));
    assert.equal(ids.some(id => selected.includes(id)), false);
  }
  assert.deepEqual(recommendedProducts(products, ["other"], [rules[0]]), []);
});
