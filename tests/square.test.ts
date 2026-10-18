import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCallback, squareUrl, validatePayments, type SquarePayment } from "../src/lib/square/protocol";

const launch = { amount: 800, applicationId: "app", locationId: "location", callbackUrl: "https://pos.example/cashier/callback", state: "order.attempt.secret", note: "KRC:order:attempt" };
test("iOS URLにJPY・指定店舗・stateとカード決済を指定する", () => {
  const url = new URL(squareUrl("ios", launch));
  assert.equal(url.protocol, "square-commerce-v1:");
  const data = JSON.parse(url.searchParams.get("data")!);
  assert.deepEqual(data.amount_money, { amount: 800, currency_code: "JPY" });
  assert.equal(data.location_id, "location"); assert.equal(data.state, launch.state);
  assert.deepEqual(data.options.supported_tender_types, ["CREDIT_CARD"]);
  assert.equal(data.options.clear_default_fees, true);
});
test("Android Intentに正しい金額・コールバック・stateを指定する", () => {
  const url = squareUrl("android", launch);
  assert.ok(url.startsWith("intent:#Intent;")); assert.ok(url.endsWith(";end"));
  assert.ok(url.includes("i.com.squareup.pos.TOTAL_AMOUNT=800;"));
  assert.ok(url.includes("S.com.squareup.pos.REQUEST_METADATA=order.attempt.secret;"));
  assert.ok(url.includes(`S.com.squareup.pos.WEB_CALLBACK_URI=${encodeURIComponent(launch.callbackUrl)};`));
});
test("iOS・Androidの成功とキャンセルを読み取る", () => {
  const ios = parseCallback(new URLSearchParams({ data: JSON.stringify({ status: "ok", state: "token", transaction_id: "txn" }) }));
  const android = parseCallback(new URLSearchParams({ "com.squareup.pos.REQUEST_METADATA": "token", "com.squareup.pos.SERVER_TRANSACTION_ID": "txn" }));
  assert.deepEqual(ios, android);
  assert.equal(parseCallback(new URLSearchParams({ data: JSON.stringify({ state: "token", error_code: "payment_canceled" }) })).errorCode, "payment_canceled");
  assert.throws(() => parseCallback(new URLSearchParams({ data: "broken" })));
  assert.throws(() => parseCallback(new URLSearchParams({ data: JSON.stringify({ transaction_id: "txn" }) })));
});
const expected = { amount: 800, locationId: "location", transactionId: "txn", createdAt: Date.parse("2026-09-15T10:00:00Z") };
const payment: SquarePayment = { id: "pay", status: "COMPLETED", location_id: "location", order_id: "txn", created_at: "2026-09-15T10:01:00Z", total_money: { amount: 800, currency: "JPY" } };
test("完了済みで金額と店舗が一致する決済を受け入れる", () => { assert.doesNotThrow(() => validatePayments([payment], expected)); });
test("偽の成功・金額違い・別店舗・古い取引・返金済みは会計済みにしない", () => {
  const changes: Partial<SquarePayment>[] = [
    { status: "APPROVED" }, { location_id: "other" }, { order_id: "other" },
    { created_at: "2026-09-14T10:00:00Z" }, { created_at: "invalid" },
    { total_money: { amount: 799, currency: "JPY" } }, { total_money: { amount: 800, currency: "USD" } },
    { refunded_money: { amount: 1 } },
  ];
  for (const change of changes) assert.throws(() => validatePayments([{ ...payment, ...change }], expected));
  assert.throws(() => validatePayments([], expected));
  assert.throws(() => validatePayments([payment, payment], { ...expected, amount: 1600 }));
});
