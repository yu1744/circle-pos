import { test } from "node:test";
import assert from "node:assert/strict";
import { DENOMINATIONS, checkSchema, closeBlockMessage, closeBlockers, closeSchema, countCash, expectedCash, movementSchema, openSchema, reportRows, sessionCsv, settle, squareCheck } from "../src/lib/register/domain";

const session = { openingFloat: 30000, cashSales: 12400, cashRefunds: 400, payIn: 5000, payOut: 1200 };
const counts = (values: Partial<Record<number, number>>) => Object.fromEntries(DENOMINATIONS.map(d => [String(d), values[d] ?? 0]));

test("理論在高は準備金＋現金売上＋入金−出金−現金返金", () => {
  assert.equal(expectedCash(session), 45800);
});
test("金種ごとの枚数から現金残高を合計する", () => {
  assert.equal(countCash(counts({ 10000: 3, 5000: 2, 1000: 5, 500: 1, 100: 3 })), 45800);
  assert.equal(countCash(counts({ 1: 7, 5: 1, 10: 2, 50: 1 })), 82);
});
test("精算は過不足・繰越準備金・銀行預入金を出す", () => {
  const result = settle(session, counts({ 10000: 3, 5000: 2, 1000: 5, 500: 1 }), 30000);
  assert.deepEqual(result, { counted: 45500, expected: 45800, difference: -300, carryOver: 30000, deposit: 15500 });
});
test("繰越準備金が実現金残高を超える精算は拒否", () => {
  assert.throws(() => settle(session, counts({ 1000: 1 }), 2000));
});
test("入力は不正な金額・枚数・理由なしを拒否", () => {
  const requestId = crypto.randomUUID(), staffToken = "a".repeat(64);
  assert.equal(movementSchema.safeParse({ requestId, staffToken, type: "pay-out", amount: 500, reason: "備品購入" }).success, true);
  for (const change of [{ amount: 0 }, { amount: 1.5 }, { reason: " " }, { type: "refund" }, { staffToken: undefined }, { staffToken: "staff-1" }]) {
    assert.equal(movementSchema.safeParse({ requestId, staffToken, type: "pay-in", amount: 500, reason: "両替", ...change }).success, false);
  }
  assert.equal(checkSchema.safeParse({ requestId, staffToken, denominations: counts({ 1000: -1 }) }).success, false);
  assert.equal(checkSchema.safeParse({ requestId, staffToken, denominations: counts({ 5000: 999 }) }).success, true);
  assert.equal(checkSchema.safeParse({ requestId, staffToken, denominations: counts({ 5000: 1000 }) }).success, false, "1金種999枚まで");
  assert.equal(checkSchema.safeParse({ requestId, staffToken, denominations: { ...counts({}), 3: 1 } }).success, true, "未知の金種は無視");
  assert.equal(closeSchema.safeParse({ requestId, staffToken, denominations: counts({}), carryOver: -1 }).success, false);
  const missing: Record<string, number> = counts({}); delete missing["2000"];
  assert.equal(closeSchema.safeParse({ requestId, staffToken, denominations: missing, carryOver: 0 }).success, false);
});
test("レジ開けは金種の枚数で受け取り、担当者のトークンが必須", () => {
  const requestId = crypto.randomUUID();
  const parsed = openSchema.parse({ requestId, staffToken: "a".repeat(64), denominations: counts({ 5000: 2, 1000: 15, 100: 50 }) });
  assert.equal(countCash(parsed.denominations), 30000);
  assert.equal(openSchema.safeParse({ requestId, denominations: counts({}) }).success, false);
  assert.equal(openSchema.safeParse({ requestId, staffToken: "a".repeat(64), openingFloat: 30000 }).success, false);
});

test("精算レポートのCSVは集計・金種・記録を含み、出金と返金はマイナスで出す", () => {
  const closed = { id: "r1", status: "closed" as const, openedAt: Date.parse("2026-10-19T09:00:00+09:00"), openedBy: "u", openedStaffName: "相澤", ...session, squareSales: 2000, salesCount: 10, refundCount: 1,
    closedAt: Date.parse("2026-10-19T17:00:00+09:00"), closedStaffName: "=佐藤", counted: 45500, expected: 45800, difference: -300, carryOver: 30000, deposit: 15500, denominations: counts({ 10000: 3, 5000: 2, 1000: 5, 500: 1 }) };
  const csv = sessionCsv(closed, [
    { id: "b", type: "pay-out", amount: 1200, reason: "備品", createdAt: closed.openedAt + 2, createdBy: "u", staffName: "相澤" },
    { id: "a", type: "open", amount: 30000, createdAt: closed.openedAt, createdBy: "u", staffName: "相澤" },
  ]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('"\'=佐藤"'), "数式の実行を防ぐ");
  assert.ok(csv.includes('"精算の枚数","3","2","0","5","1","0","0","0","0","0"'));
  assert.ok(csv.indexOf('"レジ開け","30000"') < csv.indexOf('"出金","-1200"'), "記録は時刻順で、出金はマイナス");
});

test("受け渡し前の注文が残っていたら精算を止め、種類ごとに分けて知らせる", () => {
  const order = (callNumber: string, paymentStatus: "unpaid" | "processing" | "paid" | "refunded", fulfillmentStatus: "pending" | "completed" | "cancelled") => ({ callNumber, paymentStatus, fulfillmentStatus });
  const blockers = closeBlockers([
    order("A-01", "unpaid", "pending"), order("A-02", "processing", "pending"), order("A-03", "paid", "pending"),
    order("A-04", "paid", "completed"), order("A-05", "unpaid", "cancelled"), order("A-06", "refunded", "cancelled"), order("A-07", "unpaid", "pending"),
  ]);
  assert.deepEqual([blockers.unpaid.map(o => o.callNumber), blockers.processing.map(o => o.callNumber), blockers.paid.map(o => o.callNumber), blockers.total], [["A-01", "A-07"], ["A-02"], ["A-03"], 4]);
  const message = closeBlockMessage(blockers);
  assert.match(message, /未会計 2件（A-01・A-07）/);
  assert.match(message, /Square決済の確認待ち 1件（A-02）/);
  assert.match(message, /会計済み・受け渡し前 1件（A-03）/);
  assert.equal(closeBlockers([order("A-04", "paid", "completed"), order("A-05", "unpaid", "cancelled")]).total, 0, "受け渡し済み・取消済みだけなら精算できる");
});
test("精算レポートに未会計の注文取消（void）の件数と金額を出す", () => {
  const closed = { id: "r1", status: "closed" as const, openedAt: Date.parse("2026-10-19T09:00:00+09:00"), openedBy: "u", ...session, squareSales: 0, salesCount: 3, refundCount: 0, voidCount: 2, voidAmount: 900 };
  assert.deepEqual(reportRows(closed).find(([label]) => label === "未会計の注文取消"), ["未会計の注文取消", "2件 ￥900"]);
  assert.deepEqual(reportRows({ ...closed, voidCount: undefined, voidAmount: undefined }).find(([label]) => label === "未会計の注文取消"), ["未会計の注文取消", "0件 ￥0"], "この項目より前の営業は0");
  assert.ok(sessionCsv(closed, []).includes('"未会計取消件数","未会計取消金額"'));
});
test("レジ開けを止めるときは、レジ開けの文言で知らせる", () => {
  const message = closeBlockMessage(closeBlockers([{ callNumber: "A-09", paymentStatus: "unpaid" as const, fulfillmentStatus: "pending" as const }]), "レジ開け");
  assert.match(message, /^受け渡し前の注文が残っているためレジ開けできません：未会計 1件（A-09）/);
  assert.match(message, /済ませてからレジ開けしてください。$/);
});

test("Square の照合は、アプリの売上とシステムの差を出し、Square 売上がある営業では入力を求める", () => {
  assert.deepEqual(squareCheck({ squareSales: 23100 }, 22600), { squareReported: 22600, squareDifference: -500 }, "Square 側の返金はマイナスに出る");
  assert.deepEqual(squareCheck({ squareSales: 23100 }, 23100), { squareReported: 23100, squareDifference: 0 });
  assert.deepEqual(squareCheck({ squareSales: 0 }, 1200), { squareReported: 1200, squareDifference: 1200 }, "システムを通さない決済はプラスに出る");
  assert.deepEqual(squareCheck({ squareSales: 0 }, null), { squareReported: null, squareDifference: null }, "使っていない営業は空欄でよい");
  assert.throws(() => squareCheck({ squareSales: 23100 }, undefined), /入力してください/);
  assert.throws(() => squareCheck({ squareSales: 23100 }, null), /入力してください/);
  const requestId = crypto.randomUUID(), staffToken = "a".repeat(64), denominations = counts({});
  assert.equal(closeSchema.safeParse({ requestId, staffToken, denominations, carryOver: 0, squareReported: 22600 }).success, true);
  assert.equal(closeSchema.safeParse({ requestId, staffToken, denominations, carryOver: 0, squareReported: -1 }).success, false);
  assert.equal(closeSchema.safeParse({ requestId, staffToken, denominations, carryOver: 0, squareReported: 1.5 }).success, false);
});
test("精算レポートと CSV に Square の照合結果を出す", () => {
  const closed = { id: "r1", status: "closed" as const, openedAt: Date.parse("2026-10-19T09:00:00+09:00"), openedBy: "u", ...session, squareSales: 23100, salesCount: 3, refundCount: 0, squareReported: 22600, squareDifference: -500 };
  const rows = Object.fromEntries(reportRows(closed));
  assert.equal(rows["Square売上（アプリで確認）"], "￥22,600");
  assert.equal(rows["Square差額"], "−￥500");
  assert.equal(Object.fromEntries(reportRows({ ...closed, squareReported: null, squareDifference: null }))["Square売上（アプリで確認）"], "未入力");
  const csv = sessionCsv(closed, []);
  assert.ok(csv.includes('"Square売上（アプリで確認）","Square差額"'));
  assert.ok(csv.includes('"22600","-500"'));
});
