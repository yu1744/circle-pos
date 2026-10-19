import { test } from "node:test";
import assert from "node:assert/strict";
import { priceCart } from "../src/lib/orders/domain";
import { productSchema, soldOut } from "../src/lib/products/domain";
import { WAIT_SAMPLE_LIMIT, addWaitSample, estimateWaitMinutes, removeWaitSample, type WaitSample } from "../src/lib/wait/domain";

const product = { id: "food", name: "焼きそば", price: 400, sortOrder: 1, isAvailable: true, isHidden: false };
test("残数を超える注文と残数0の商品は拒否し、残数なしは制限しない", () => {
  assert.equal(priceCart([{ productId: "food", quantity: 3 }], [{ ...product, stock: 3 }]).length, 1);
  assert.throws(() => priceCart([{ productId: "food", quantity: 4 }], [{ ...product, stock: 3 }]), /残り3個/);
  assert.throws(() => priceCart([{ productId: "food", quantity: 1 }], [{ ...product, stock: 0 }]), /売り切れ/);
  assert.equal(priceCart([{ productId: "food", quantity: 20 }], [{ ...product, stock: null }]).length, 1);
  assert.equal(priceCart([{ productId: "food", quantity: 20 }], [product]).length, 1);
});
test("残数0は販売状態にかかわらず売り切れ", () => {
  assert.equal(soldOut({ isAvailable: true, stock: 0 }), true);
  assert.equal(soldOut({ isAvailable: true, stock: 1 }), false);
  assert.equal(soldOut({ isAvailable: true, stock: null }), false);
  assert.equal(soldOut({ isAvailable: false, stock: 5 }), true);
});
test("商品入力の残数は0以上の整数か空（null）", () => {
  const base = { name: "焼きそば", price: 400, category: "", imageUrl: "", sortOrder: 1, isAvailable: true, isHidden: false, revision: 0 };
  for (const stock of [null, 0, 50]) assert.equal(productSchema.safeParse({ ...base, stock, stockBase: null }).success, true);
  for (const stock of [-1, 1.5]) assert.equal(productSchema.safeParse({ ...base, stock }).success, false);
});

const now = Date.parse("2026-10-19T12:00:00+09:00");
const minutes = (values: number[], ageMinutes = 1): WaitSample[] => values.map((m, i) => ({ orderId: `o${i}`, readyAt: now - ageMinutes * 60_000 - i, duration: m * 60_000 }));
test("待ち時間は調理待ちが少ない間・記録が足りない間は出さない", () => {
  assert.equal(estimateWaitMinutes(minutes([5, 6, 7]), 2, now), null);
  assert.equal(estimateWaitMinutes(minutes([5, 6]), 5, now), null);
  assert.equal(estimateWaitMinutes(minutes([5, 6, 7]), 3, now), 6);
});
test("材料切れなどの外れ値を外して中央値で見積もる", () => {
  assert.equal(estimateWaitMinutes(minutes([8, 9, 10, 10, 11, 12, 95]), 5, now), 10);
  // 外れ値を外さずに平均すると約22分になってしまう
});
test("1時間より前の記録は使わない", () => {
  assert.equal(estimateWaitMinutes(minutes([5, 6, 7], 61), 5, now), null);
});
test("記録は直近の件数だけ残し、調理待ちに戻した注文は外す", () => {
  let samples: WaitSample[] = [];
  for (let i = 0; i < WAIT_SAMPLE_LIMIT + 5; i++) samples = addWaitSample(samples, { orderId: `o${i}`, readyAt: i, duration: 60_000 });
  assert.equal(samples.length, WAIT_SAMPLE_LIMIT);
  assert.equal(samples[0].orderId, "o5");
  samples = addWaitSample(samples, { orderId: "o10", readyAt: 100, duration: 120_000 });
  assert.equal(samples.filter(s => s.orderId === "o10").length, 1, "同じ注文は二重に数えない");
  assert.equal(removeWaitSample(samples, "o10").some(s => s.orderId === "o10"), false);
});
