import { test } from "node:test";
import assert from "node:assert/strict";
import { assertAction, businessDate, callNumber, cartSchema, initialKitchenState, priceCart } from "../src/lib/orders/domain";

const products = [{ id: "yakisoba", name: "焼きそば", price: 400, isAvailable: true, sortOrder: 1 }];
test("調理なしだけの注文は受け渡し可能にし、混在・未設定の商品は調理待ちにする", () => {
  const now = 123456;
  assert.deepEqual(initialKitchenState([{ requiresCooking: false }, { requiresCooking: false }], now), { kitchenStatus: "ready", readyAt: now });
  for (const products of [[{ requiresCooking: true }], [{}], [{ requiresCooking: false }, { requiresCooking: true }], [{ requiresCooking: false }, {}], []]) {
    assert.deepEqual(initialKitchenState(products, now), { kitchenStatus: "queued", readyAt: null });
  }
  const ready = { ...initialKitchenState([{ requiresCooking: false }], now), paymentStatus: "unpaid", fulfillmentStatus: "pending" } as const;
  assert.throws(() => assertAction(ready, "complete"), /会計完了後/);
  assert.doesNotThrow(() => assertAction({ ...ready, paymentStatus: "paid" }, "complete"));
});
test("注文時の価格をサーバーの商品マスターから確定する", () => {
  const items = priceCart([{ productId: "yakisoba", quantity: 2 }], products);
  assert.deepEqual(items, [{ productId: "yakisoba", name: "焼きそば", price: 400, quantity: 2, taxRate: 8 }], "税率未設定の商品は8%で確定");
  products[0].name = "ソース焼きそば";
  assert.equal(items[0].name, "焼きそば");
});
test("売切れ・不存在・重複商品・不正価格を拒否する", () => {
  assert.throws(() => priceCart([{ productId: "missing", quantity: 1 }], products));
  assert.throws(() => priceCart([{ productId: "yakisoba", quantity: 1 }], [{ ...products[0], isAvailable: false }]));
  assert.throws(() => priceCart([{ productId: "yakisoba", quantity: 1 }], [{ ...products[0], price: 1.5 }]));
  assert.throws(() => priceCart([{ productId: "yakisoba", quantity: 1 }, { productId: "yakisoba", quantity: 2 }], products));
});
test("カートのゼロ・負数・小数・過大数量とパス注入を拒否する", () => {
  for (const quantity of [0, -1, 1.5, 21]) assert.equal(cartSchema.safeParse({ requestId: crypto.randomUUID(), items: [{ productId: "yakisoba", quantity }] }).success, false);
  assert.equal(cartSchema.safeParse({ requestId: crypto.randomUUID(), items: [{ productId: "../orders", quantity: 1 }] }).success, false);
  assert.equal(cartSchema.safeParse({ requestId: crypto.randomUUID(), items: [] }).success, false);
});
test("採番は99件を超えても衝突せず、日本時間で日付が変わる", () => {
  assert.equal(callNumber(1), "A-01"); assert.equal(callNumber(100), "A-100");
  assert.equal(businessDate(new Date("2026-09-15T14:59:59Z")), "2026-09-15");
  assert.equal(businessDate(new Date("2026-09-15T15:00:00Z")), "2026-09-16");
});
test("未会計で調理でき、決済済みだけを手渡し完了にできる", () => {
  const order = { kitchenStatus: "queued", paymentStatus: "unpaid", fulfillmentStatus: "pending" } as const;
  assert.doesNotThrow(() => assertAction(order, "ready"));
  assert.doesNotThrow(() => assertAction(order, "cash-payment"));
  assert.throws(() => assertAction({ ...order, kitchenStatus: "ready" }, "complete"));
  assert.doesNotThrow(() => assertAction({ ...order, kitchenStatus: "ready", paymentStatus: "paid" }, "complete"));
});
test("Square確認待ちと会計済みへの重複会計を拒否する", () => {
  for (const paymentStatus of ["processing", "paid"] as const) {
    const order = { kitchenStatus: "ready", paymentStatus, fulfillmentStatus: "pending" } as const;
    assert.throws(() => assertAction(order, "square"));
    assert.throws(() => assertAction(order, "cash-payment"));
  }
  assert.throws(() => assertAction({ kitchenStatus: "ready", paymentStatus: "paid", fulfillmentStatus: "completed" }, "ready"));
});

test("調理前でも現金・Square会計できるが、受け渡しは調理と会計の両方が必要", () => {
  const order = { kitchenStatus: "queued", paymentStatus: "unpaid", fulfillmentStatus: "pending" } as const;
  assert.doesNotThrow(() => assertAction(order, "cash-payment"));
  assert.doesNotThrow(() => assertAction(order, "square"));
  assert.throws(() => assertAction({ ...order, paymentStatus: "paid" }, "complete"));
  assert.throws(() => assertAction({ ...order, kitchenStatus: "ready" }, "complete"));
});
test("未会計だけキャンセルでき、終了した注文は操作できない", () => {
  for (const kitchenStatus of ["queued", "ready"] as const) {
    const order = { kitchenStatus, paymentStatus: "unpaid", fulfillmentStatus: "pending" } as const;
    assert.doesNotThrow(() => assertAction(order, "cancel"));
    for (const paymentStatus of ["paid", "processing"] as const) assert.throws(() => assertAction({ ...order, paymentStatus }, "cancel"));
    for (const fulfillmentStatus of ["cancelled", "completed"] as const) {
      for (const action of ["ready", "undo-ready", "cancel", "cash-payment", "square", "complete"] as const) assert.throws(() => assertAction({ ...order, fulfillmentStatus }, action));
    }
  }
});
test("会計状態に関係なく受け渡し前の調理完了を取り消せる", () => {
  for (const paymentStatus of ["unpaid", "processing", "paid"] as const) assert.doesNotThrow(() => assertAction({ kitchenStatus: "ready", paymentStatus, fulfillmentStatus: "pending" }, "undo-ready"));
});
