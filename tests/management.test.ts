import { test } from "node:test";
import assert from "node:assert/strict";
import { productSchema } from "../src/lib/products/domain";
import { priceCart } from "../src/lib/orders/domain";
import { salesBounds, summarizeCancellations, summarizeSales, salesCsv } from "../src/lib/sales/domain";
import type { Order } from "../src/types/order";

const product = { name: "焼きそば", price: 400, category: "フード", imageUrl: "", sortOrder: 1, isAvailable: true, isHidden: false, revision: 0 };
test("商品入力は空名・不正金額・画像URL・不正な版番号を拒否", () => {
  assert.equal(productSchema.safeParse(product).success, true);
  for (const change of [{ name: " " }, { price: 0 }, { price: 1.5 }, { price: 100001 }, { imageUrl: "http://example.com/a" }, { imageUrl: "javascript:alert(1)" }, { sortOrder: -1 }, { revision: -1 }]) {
    assert.equal(productSchema.safeParse({ ...product, ...change }).success, false);
  }
  assert.equal(productSchema.safeParse({ ...product, imageUrl: "https://example.com/a" }).success, true);
});
test("販売停止商品は古いカートからも注文できない", () => {
  assert.throws(() => priceCart([{ productId: "food", quantity: 1 }], [{ ...product, id: "food", isHidden: true }]));
});
test("調理の有無は省略・true・falseを受け付け、文字列・数値を拒否する", () => {
  for (const requiresCooking of [undefined, true, false]) assert.equal(productSchema.safeParse({ ...product, requiresCooking }).success, true);
  for (const requiresCooking of ["false", 0, null]) assert.equal(productSchema.safeParse({ ...product, requiresCooking }).success, false);
});
const bounds = salesBounds({ from: "2026-09-16", to: "2026-09-16" });
function order(changes: Partial<Order> = {}): Order {
  return { id: "order", callNumber: "A-01", businessDate: "2026-09-15", items: [{ productId: "food", name: "旧商品名", price: 400, quantity: 2 }], totalAmount: 800, kitchenStatus: "ready", paymentStatus: "paid", paymentMethod: "cash", fulfillmentStatus: "completed", createdAt: bounds.start - 1000, readyAt: bounds.start, paidAt: bounds.start, completedAt: bounds.start, activeAttemptId: null, ...changes };
}
test("売上は日本時間の会計日を使い、終了日翌日と未会計を除外", () => {
  assert.equal(bounds.start, Date.parse("2026-09-15T15:00:00Z"));
  const report = summarizeSales([order(), order({ id: "square", paidAt: bounds.end - 1, paymentMethod: "square", fulfillmentStatus: "pending" }), order({ paidAt: bounds.end }), order({ paidAt: bounds.start - 1 }), order({ paymentStatus: "unpaid", paidAt: null }), order({ paymentStatus: "processing" })], bounds.start, bounds.end);
  assert.equal(report.count, 2); assert.equal(report.amount, 1600);
  assert.equal(report.cash, 800); assert.equal(report.square, 800);
  assert.deepEqual(report.daily, [{ date: "2026-09-16", count: 2, amount: 1600, cash: 800, square: 800 }]);
});
test("価格変更前後の商品は注文価格で合算し最新の商品名を表示", () => {
  const report = summarizeSales([order({ id: "new", paidAt: bounds.start + 1, totalAmount: 500, items: [{ productId: "food", name: "新商品名", price: 500, quantity: 1 }] }), order()], bounds.start, bounds.end);
  assert.deepEqual(report.products, [{ id: "food", name: "新商品名", quantity: 3, amount: 1300 }]);
  assert.equal(report.amount, 1300);
});
test("空期間・逆順・存在しない日付を適切に処理", () => {
  assert.equal(summarizeSales([], bounds.start, bounds.end).count, 0);
  assert.throws(() => salesBounds({ from: "2026-09-17", to: "2026-09-16" }));
  assert.throws(() => salesBounds({ from: "2026-02-30", to: "2026-03-01" }));
});
test("CSVは引用符と改行をエスケープし数式実行を防ぐ", () => {
  const report = summarizeSales([order({ items: [{ productId: "food", name: '=SUM(1,2)\n"test"', quantity: 2, price: 400 }] })], bounds.start, bounds.end);
  const csv = salesCsv({ ...report, cancellations: [], from: bounds.from, to: bounds.to, generatedAt: 0 });
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('"\'=SUM(1,2)\n""test"""'));
  assert.ok(csv.includes('"800","1","800","0"'));
});

test("時間別売上は日本時間で時刻境界を分け、日付を混ぜず合計が一致する", () => {
  const end = bounds.end + 86400000;
  const report = summarizeSales([
    order({ id: "a", paidAt: bounds.start + 3599999 }),
    order({ id: "b", paidAt: bounds.start + 3600000, paymentMethod: "square" }),
    order({ id: "c", paidAt: bounds.end - 1 }),
    order({ id: "d", paidAt: bounds.end }),
    order({ id: "e", paidAt: end }),
    order({ id: "f", paymentStatus: "processing" }),
  ], bounds.start, end);
  assert.deepEqual(report.hourly.map(row => [row.date, row.hour, row.amount]), [
    ["2026-09-16", 0, 800], ["2026-09-16", 1, 800], ["2026-09-16", 23, 800], ["2026-09-17", 0, 800],
  ]);
  assert.equal(report.hourly[1].square, 800);
  for (const key of ["amount", "count", "cash", "square"] as const) assert.equal(report.hourly.reduce((sum, row) => sum + row[key], 0), report[key]);
  assert.deepEqual(summarizeSales([], bounds.start, bounds.end).hourly, []);
});

test("担当者別は担当者IDで合算し、担当者なしの会計をまとめる", () => {
  const report = summarizeSales([
    order({ id: "a", paidStaffId: "s1", paidStaffName: "旧名" }),
    order({ id: "b", paidStaffId: "s1", paidStaffName: "山田", paidAt: bounds.start + 1, paymentMethod: "square" }),
    order({ id: "c" }),
  ], bounds.start, bounds.end);
  assert.deepEqual(report.staff, [
    { id: "s1", name: "山田", count: 2, amount: 1600, cash: 800, square: 800 },
    { id: "", name: "担当者なし", count: 1, amount: 800, cash: 800, square: 0 },
  ]);
});
test("キャンセル・取消は期間内の日時で抽出し、種類・理由・担当者を出す", () => {
  const list = summarizeCancellations([
    order({ id: "cancel", fulfillmentStatus: "cancelled", paymentStatus: "unpaid", cancelledAt: bounds.start + 10, cancelReason: "注文間違い", cancelStaffName: "山田" }),
    order({ id: "refund", fulfillmentStatus: "cancelled", paymentStatus: "refunded", cancelledAt: bounds.start + 20, refundReason: "返品", refundStaffName: "佐藤" }),
    order({ id: "old", fulfillmentStatus: "cancelled", paymentStatus: "unpaid", cancelledAt: bounds.start - 1 }),
    order({ id: "done" }),
  ], bounds.start, bounds.end);
  assert.deepEqual(list.map(c => [c.id, c.kind, c.reason, c.staffName]), [["refund", "refund", "返品", "佐藤"], ["cancel", "cancel", "注文間違い", "山田"]]);
});
test("会計取消（現金返金）は取り消した日に差し引き、日をまたいでも各日の売上が精算と一致する", () => {
  const day1 = salesBounds({ from: "2026-10-19", to: "2026-10-19" }), day2 = salesBounds({ from: "2026-10-20", to: "2026-10-20" }), both = salesBounds({ from: "2026-10-19", to: "2026-10-20" });
  const refunded = order({ id: "r", paymentStatus: "refunded", fulfillmentStatus: "cancelled", paidAt: day1.start + 3_600_000, refundedAt: day2.start + 3_600_000 });
  const kept = order({ id: "k", paidAt: day2.start + 7_200_000 });
  const first = summarizeSales([refunded, kept], day1.start, day1.end);
  assert.deepEqual([first.amount, first.count, first.cash, first.refunds], [800, 1, 800, 0], "会計した日には売上に入る");
  const second = summarizeSales([refunded, kept], day2.start, day2.end);
  assert.deepEqual([second.amount, second.count, second.cash, second.refunds, second.refundCount], [0, 0, 0, 800, 1], "取り消した日に差し引く（800 − 800）");
  assert.equal(second.products.find(p => p.id === "food")?.quantity, 0, "商品別も差し引く");
  assert.equal(second.taxes.reduce((sum, t) => sum + t.amount, 0), second.amount, "税率別も差し引く");
  const total = summarizeSales([refunded, kept], both.start, both.end);
  assert.deepEqual([total.amount, total.count, total.refunds], [800, 1, 800], "期間全体では取り消した分が消える");
  assert.deepEqual(total.daily.map(d => [d.date, d.amount]), [["2026-10-19", 800], ["2026-10-20", 0]]);
});
