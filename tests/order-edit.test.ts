import { test } from "node:test";
import assert from "node:assert/strict";
import { orderEditSchema, planOrderEdit } from "../src/lib/orders/edit";
import type { OrderItem, Product } from "../src/types/order";

const product = (id: string, price: number, stock: number | null = null): Product => ({ id, name: id, price, isAvailable: true, isHidden: false, sortOrder: 0, stock, taxRate: 8 });
const products = [product("a", 400, 10), product("b", 500), product("c", 300, 1)];
const current: OrderItem[] = [{ productId: "a", name: "a", price: 350, quantity: 2, taxRate: 8, discountExcluded: true }, { productId: "b", name: "b", price: 500, quantity: 1, taxRate: 8 }];

test("注文の編集：もとの品目は注文したときの価格のまま、足す品目は今の価格。残数は増えた分を減らし、消した分を戻す", () => {
  const plan = planOrderEdit(current, [{ productId: "a", quantity: 3 }, { productId: "c", quantity: 1 }], products);
  assert.deepEqual(plan.items.map(i => [i.productId, i.price, i.quantity]), [["a", 350, 3], ["c", 300, 1]]);
  assert.equal(plan.items[0].discountExcluded, undefined, "クーポンの対象外の印は外す");
  assert.deepEqual([...plan.stock.entries()].sort(), [["a", -1], ["c", -1]], "b は残数の制限がないので触らない");
  assert.equal(plan.increased, true);
  assert.equal(plan.changed, true);
});

test("注文の編集：減らすだけなら調理待ちに戻さない。何も変えなければ changed は false", () => {
  const fewer = planOrderEdit(current, [{ productId: "a", quantity: 1 }, { productId: "b", quantity: 1 }], products);
  assert.equal(fewer.increased, false);
  assert.deepEqual([...fewer.stock.entries()], [["a", 1]]);
  assert.equal(planOrderEdit(current, [{ productId: "a", quantity: 2 }, { productId: "b", quantity: 1 }], products).changed, false);
});

test("注文の編集：残数が足りない・販売していない商品は足せない。入力は品目1つ以上・重複なし", () => {
  assert.throws(() => planOrderEdit(current, [{ productId: "a", quantity: 13 }], products), /残り10個/);
  assert.throws(() => planOrderEdit(current, [{ productId: "c", quantity: 2 }], products), /残り1個/);
  assert.throws(() => planOrderEdit(current, [{ productId: "z", quantity: 1 }], products), /販売を終了/);
  const token = "a".repeat(64);
  assert.equal(orderEditSchema.safeParse({ staffToken: token, items: [] }).success, false);
  assert.equal(orderEditSchema.safeParse({ staffToken: token, items: [{ productId: "a", quantity: 1 }, { productId: "a", quantity: 2 }] }).success, false);
  assert.equal(orderEditSchema.safeParse({ staffToken: token, items: [{ productId: "a", quantity: 21 }] }).success, false);
});
