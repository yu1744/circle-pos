import { test } from "node:test";
import assert from "node:assert/strict";
import { productSchema, salePriceOf, unitPrice } from "../src/lib/products/domain";
import { priceCart } from "../src/lib/orders/domain";
import { allocateDiscount, subtotalOf, taxBreakdown } from "../src/lib/orders/tax";

const product = { name: "焼きそば", price: 500, category: "フード", imageUrl: "", sortOrder: 1, isAvailable: true, isHidden: false, revision: 0 };
test("セール価格は元の価格より安い1円以上の整数だけ。空欄（null）・未設定はセールなし", () => {
  for (const salePrice of [400, 1, 499, null, undefined]) assert.equal(productSchema.safeParse({ ...product, salePrice }).success, true, String(salePrice));
  for (const salePrice of [500, 600, 0, -1, 1.5, 100_001]) assert.equal(productSchema.safeParse({ ...product, salePrice }).success, false, String(salePrice));
  const error = productSchema.safeParse({ ...product, salePrice: 500 }).error;
  assert.deepEqual(error?.issues[0].path, ["salePrice"]);
});
test("今のセール価格：元の価格以上・不正な値はセールとして扱わない", () => {
  assert.equal(salePriceOf({ price: 500, salePrice: 400 }), 400);
  assert.equal(salePriceOf({ price: 500 }), null);
  assert.equal(salePriceOf({ price: 500, salePrice: null }), null);
  assert.equal(salePriceOf({ price: 500, salePrice: 500 }), null, "元の価格を下げてセール価格と同じになった");
  assert.equal(salePriceOf({ price: 300, salePrice: 400 }), null);
  assert.equal(salePriceOf({ price: 500, salePrice: 0 }), null);
  assert.equal(salePriceOf({ price: 500, salePrice: 399.5 }), null);
  assert.equal(unitPrice({ price: 500, salePrice: 400 }), 400);
  assert.equal(unitPrice({ price: 500, salePrice: 600 }), 500);
});
test("セール中の商品はセール価格で注文を受け、元の価格を listPrice に残す", () => {
  const products = [
    { id: "yakisoba", name: "焼きそば", price: 500, salePrice: 400, isAvailable: true, sortOrder: 1 },
    { id: "beer", name: "ビール", price: 600, taxRate: 10 as const, isAvailable: true, sortOrder: 2 },
    { id: "broken", name: "かき氷", price: 300, salePrice: 300, isAvailable: true, sortOrder: 3 },
  ];
  const items = priceCart([{ productId: "yakisoba", quantity: 2 }, { productId: "beer", quantity: 1 }, { productId: "broken", quantity: 1 }], products);
  assert.deepEqual(items, [
    { productId: "yakisoba", quantity: 2, name: "焼きそば", price: 400, taxRate: 8, listPrice: 500 },
    { productId: "beer", quantity: 1, name: "ビール", price: 600, taxRate: 10 },
    { productId: "broken", quantity: 1, name: "かき氷", price: 300, taxRate: 8 },
  ]);
  assert.equal(subtotalOf(items), 1700);
});
test("セール価格の品目の消費税は、請求するセール価格から計算する（割引の配分も同じ）", () => {
  const items = priceCart([{ productId: "yakisoba", quantity: 2 }, { productId: "beer", quantity: 1 }], [
    { id: "yakisoba", name: "焼きそば", price: 500, salePrice: 400, isAvailable: true, sortOrder: 1 },
    { id: "beer", name: "ビール", price: 600, salePrice: 550, taxRate: 10, isAvailable: true, sortOrder: 2 },
  ]);
  assert.deepEqual(taxBreakdown(items), [{ rate: 8, amount: 800, tax: 59 }, { rate: 10, amount: 550, tax: 50 }]);
  assert.deepEqual(allocateDiscount(items, 135).map(g => [g.rate, g.gross, g.discount]), [[8, 800, 80], [10, 550, 55]]);
  assert.deepEqual(taxBreakdown(items, 135), [{ rate: 8, amount: 720, tax: 53 }, { rate: 10, amount: 495, tax: 45 }]);
});
