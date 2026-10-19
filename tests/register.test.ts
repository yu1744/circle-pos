import { test } from "node:test";
import assert from "node:assert/strict";
import { DENOMINATIONS, checkSchema, closeSchema, countCash, expectedCash, movementSchema, openSchema, sessionCsv, settle } from "../src/lib/register/domain";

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
