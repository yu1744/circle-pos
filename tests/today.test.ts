import { test } from "node:test";
import assert from "node:assert/strict";
import { todaySummary } from "../src/lib/register/today";
import type { Order, RegisterSession } from "../src/types/order";

const order = (id: string, change: Partial<Order>): Order => ({ id, callNumber: id, businessDate: "2026-10-23", items: [], totalAmount: 400, kitchenStatus: "queued", paymentStatus: "unpaid", paymentMethod: null, fulfillmentStatus: "pending", createdAt: 0, readyAt: null, paidAt: null, completedAt: null, activeAttemptId: null, sessionId: "r1", ...change });
const session = { id: "r1", status: "open", openedAt: 1000, cashSales: 5000, cashRefunds: 400, squareSales: 2000, salesCount: 9 } as RegisterSession;

test("本日の営業：売上は現金（取消を引く）と Square、件数は営業の記録と注文から数える", () => {
  const orders = [
    order("a", {}), // 未会計・調理待ち
    order("b", { kitchenStatus: "ready", paymentStatus: "paid" }), // 受取待ち
    order("c", { kitchenStatus: "ready", paymentStatus: "unpaid" }), // 未会計・受取待ち
    order("d", { fulfillmentStatus: "completed", paymentStatus: "paid" }),
    order("e", { fulfillmentStatus: "cancelled" }), // 未会計の取消は注文に数えない
    order("f", { fulfillmentStatus: "cancelled", paymentStatus: "refunded" }), // 会計取消は注文に数える
    order("old", { sessionId: "r0" }), // 前の営業から残った受け渡し前の注文
  ];
  const today = todaySummary(orders, session);
  assert.equal(today.open, true);
  assert.equal(today.sales, 6600);
  assert.equal(today.cash, 4600);
  assert.equal(today.paidCount, 9);
  assert.equal(today.orderCount, 5);
  assert.equal(today.unpaid, 3, "前の営業の受け渡し前の注文も数える");
  assert.equal(today.cooking, 2);
  assert.equal(today.ready, 2);
});

test("本日の営業：レジ開け前は0で、準備中にする", () => {
  const today = todaySummary([order("a", {})], null);
  assert.equal(today.open, false);
  assert.equal(today.sales, 0);
  assert.equal(today.orderCount, 0);
  assert.equal(today.unpaid, 1);
});
