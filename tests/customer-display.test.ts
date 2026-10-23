import { test } from "node:test";
import assert from "node:assert/strict";
import { STALE_MS, THANKS_MS, customerDisplayOf, customerViewOf, publishCustomerDisplaySchema, screenOf, type CustomerDisplayState } from "../src/lib/customer-display/domain";
import type { Order } from "../src/types/order";

const order = (changes: Partial<Order> = {}): Order => ({
  id: "o1", callNumber: "A-07", businessDate: "2026-10-23",
  items: [{ productId: "p0", name: "焼きそば", price: 400, quantity: 2 }, { productId: "p1", name: "ラムネ", price: 150, quantity: 1 }],
  totalAmount: 950, kitchenStatus: "queued", paymentStatus: "unpaid", paymentMethod: null, fulfillmentStatus: "pending",
  createdAt: 0, readyAt: null, paidAt: null, completedAt: null, activeAttemptId: null,
  paidStaffName: "相澤", couponCode: "CPN-AAAA-BBBB-CCCC", discountReason: "スタッフ割引", ...changes,
});

test("お客様表示：見せてよい項目だけを作る（注文ID・担当者・割引の理由・クーポンのコードは入れない）", () => {
  const view = customerViewOf(order(), null);
  assert.deepEqual(view, { phase: "order", callNumber: "A-07", items: [{ name: "焼きそば", quantity: 2, amount: 800 }, { name: "ラムネ", quantity: 1, amount: 150 }], subtotal: 950, discount: 0, total: 950, received: null, change: null });
  const text = JSON.stringify(view);
  for (const secret of ["o1", "相澤", "スタッフ割引", "CPN-", "p0"]) assert.ok(!text.includes(secret), secret);
  assert.ok(publishCustomerDisplaySchema.safeParse({ displayId: "main", view }).success);
});

test("お客様表示：割引・現金のお預かりとお釣り", () => {
  const discounted = order({ subtotal: 950, discountAmount: 100, totalAmount: 850 });
  assert.equal(customerViewOf(discounted, null).phase, "order");
  const typed = customerViewOf(discounted, "1000");
  assert.ok(typed.phase === "order");
  assert.equal(typed.discount, 100); assert.equal(typed.total, 850);
  assert.equal(typed.received, 1000); assert.equal(typed.change, 150);
  // 不足のときはお預かりだけ出し、お釣りは出さない。空・数字以外は出さない。
  const short = customerViewOf(discounted, "500");
  assert.ok(short.phase === "order" && short.received === 500 && short.change === null);
  for (const cash of ["", "abc", "0"]) { const v = customerViewOf(discounted, cash); assert.ok(v.phase === "order" && v.received === null, cash); }
});

test("お客様表示：会計済みはサーバーに記録したお預かりからお釣りを出す。受け渡し済み・キャンセル・選んでいないときは idle", () => {
  const paid = customerViewOf(order({ paymentStatus: "paid", paymentMethod: "cash", cashReceived: 1000 }), null);
  assert.ok(paid.phase === "paid" && paid.received === 1000 && paid.change === 50);
  const square = customerViewOf(order({ paymentStatus: "paid", paymentMethod: "square" }), "5000");
  assert.ok(square.phase === "paid" && square.received === null && square.change === null);
  assert.equal(customerViewOf(order({ paymentStatus: "processing" }), "1000").phase, "order", "Square の決済中も合計を出す");
  assert.deepEqual(customerViewOf(order({ fulfillmentStatus: "completed", paymentStatus: "paid" }), null), { phase: "idle" });
  assert.deepEqual(customerViewOf(order({ fulfillmentStatus: "cancelled", paymentStatus: "refunded" }), null), { phase: "idle" });
  assert.deepEqual(customerViewOf(null, null), { phase: "idle" });
});

test("お客様表示：会計のあと「ありがとうございました」はしばらくだけ。古い表示は片付ける", () => {
  const now = 1_000_000_000;
  const shown = (changes: object): CustomerDisplayState => ({ ...customerViewOf(order(changes), null), updatedAt: now } as CustomerDisplayState);
  assert.equal(screenOf(null, now, null), "idle");
  assert.equal(screenOf(shown({}), now, null), "order");
  assert.equal(screenOf(shown({}), now + STALE_MS + 1, null), "idle", "受付・会計を閉じたまま残った表示");
  const paid = shown({ paymentStatus: "paid", paymentMethod: "cash" });
  assert.equal(screenOf(paid, now, now), "thanks");
  assert.equal(screenOf(paid, now + THANKS_MS, now), "idle");
  assert.equal(screenOf(paid, now, null), "idle");
});

test("お客様表示：送る内容と Firestore の値は形を確かめる（余計な項目・大きすぎる値は通さない）", () => {
  const view = customerViewOf(order(), null);
  assert.ok(!publishCustomerDisplaySchema.safeParse({ displayId: "main", view: { ...view, orderId: "o1" } }).success);
  assert.ok(!publishCustomerDisplaySchema.safeParse({ displayId: "../x", view }).success);
  assert.ok(!publishCustomerDisplaySchema.safeParse({ displayId: "main", view, staffToken: "a" }).success);
  assert.ok(!publishCustomerDisplaySchema.safeParse({ displayId: "main", view: { ...view, items: Array.from({ length: 31 }, () => view.phase === "order" ? view.items[0] : null) } }).success);
  assert.deepEqual(customerDisplayOf({ phase: "idle", updatedAt: 5 }), { phase: "idle", updatedAt: 5 });
  assert.equal(customerDisplayOf({ phase: "order" }), null);
  assert.equal(customerDisplayOf(undefined), null);
});
