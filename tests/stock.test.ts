import { test } from "node:test";
import assert from "node:assert/strict";
import { STOCK_MAX, nextStock, stockChangeSchema } from "../src/lib/products/domain";

test("残数の足し引き：0未満・上限を超えない。制限なしの商品には足し引きできない", () => {
  assert.equal(nextStock(10, { mode: "add", amount: 5 }), 15);
  assert.equal(nextStock(3, { mode: "add", amount: -5 }), 0, "0未満にはしない");
  assert.equal(nextStock(STOCK_MAX - 1, { mode: "add", amount: 10 }), STOCK_MAX);
  assert.throws(() => nextStock(null, { mode: "add", amount: 1 }), /先に「残数を入れる」/);
  assert.throws(() => nextStock(undefined, { mode: "add", amount: 1 }));
  assert.equal(nextStock(null, { mode: "set", amount: 30 }), 30, "制限なしでも数を入れられる");
  assert.equal(nextStock(7, { mode: "unlimited" }), null);
});

test("残数の変更の入力：0を足す・小数・上限超え・負の残数・知らない種類は受け付けない", () => {
  assert.ok(stockChangeSchema.safeParse({ mode: "add", amount: -3 }).success);
  for (const bad of [{ mode: "add", amount: 0 }, { mode: "add", amount: 1.5 }, { mode: "set", amount: -1 }, { mode: "set", amount: STOCK_MAX + 1 }, { mode: "reset" }])
    assert.equal(stockChangeSchema.safeParse(bad).success, false, JSON.stringify(bad));
});
