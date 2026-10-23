import { test } from "node:test";
import assert from "node:assert/strict";
import { allocateDiscount, discountAmount, rateOf, taxBreakdown } from "../src/lib/orders/tax";

const items = [
  { productId: "food", name: "焼きそば", price: 400, quantity: 2, taxRate: 8 as const },
  { productId: "beer", name: "ビール", price: 500, quantity: 1, taxRate: 10 as const },
  { productId: "old", name: "税率未設定", price: 100, quantity: 1 },
];
test("税率未設定は8%として扱う", () => {
  assert.equal(rateOf({}), 8);
  assert.equal(rateOf({ taxRate: 10 }), 10);
});
test("税率ごとの対象額と内税額（切り捨て）", () => {
  assert.deepEqual(taxBreakdown(items), [{ rate: 8, amount: 900, tax: 66 }, { rate: 10, amount: 500, tax: 45 }]);
});
test("割引は税率ごとの金額に比例して配分し、合計を割引額に一致させる", () => {
  const groups = allocateDiscount(items, 101);
  assert.equal(groups.reduce((sum, g) => sum + g.discount, 0), 101);
  assert.deepEqual(groups.map(g => [g.rate, g.discount]), [[8, 65], [10, 36]]);
  assert.deepEqual(taxBreakdown(items, 101), [{ rate: 8, amount: 835, tax: 61 }, { rate: 10, amount: 464, tax: 42 }]);
});
test("割引額は金額・率で決まり、小計を超えない", () => {
  assert.equal(discountAmount(1400, { type: "amount", value: 200 }), 200);
  assert.equal(discountAmount(1400, { type: "percent", value: 15 }), 210);
  assert.equal(discountAmount(1399, { type: "percent", value: 10 }), 139, "1円未満切り捨て");
  assert.equal(discountAmount(1400, { type: "amount", value: 5000 }), 1400);
});

test("クーポンの対象外の品目には割引を配分しない（税率ごとの対象額と消費税が正しくなる）", () => {
  const items = [
    { productId: "a", name: "焼きそば", price: 500, quantity: 2, taxRate: 8 as const },
    { productId: "b", name: "記念グッズ", price: 1000, quantity: 1, taxRate: 10 as const, discountExcluded: true },
  ];
  // 対象は焼きそば（8%・1000円）だけ。10%引きの100円はすべて8%に配分する。
  assert.deepEqual(allocateDiscount(items, 100), [{ rate: 8, gross: 1000, discount: 100 }, { rate: 10, gross: 1000, discount: 0 }]);
  assert.deepEqual(taxBreakdown(items, 100), [{ rate: 8, amount: 900, tax: 66 }, { rate: 10, amount: 1000, tax: 90 }]);
  // 印がなければ今までどおり全体に比例して配分する。
  assert.deepEqual(allocateDiscount(items.map(({ discountExcluded: _, ...i }) => i), 100), [{ rate: 8, gross: 1000, discount: 50 }, { rate: 10, gross: 1000, discount: 50 }]);
  // 同じ税率の中に対象と対象外があるときも、対象の分だけで按分し、合計は割引額に一致する。
  const mixed = [{ productId: "a", name: "A", price: 333, quantity: 1, taxRate: 8 as const }, { productId: "c", name: "C", price: 667, quantity: 1, taxRate: 10 as const }, { productId: "d", name: "D", price: 500, quantity: 1, taxRate: 10 as const, discountExcluded: true }];
  const groups = allocateDiscount(mixed, 101);
  assert.equal(groups.reduce((sum, g) => sum + g.discount, 0), 101);
  assert.ok(groups.find(g => g.rate === 10)!.discount <= 667, "対象外の分まで割り引かない");
});
