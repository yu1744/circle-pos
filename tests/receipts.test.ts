import { test } from "node:test";
import assert from "node:assert/strict";
import { manualReceiptReference, manualReceiptSchema, manualTaxes } from "../src/lib/receipts/domain";
import { receiptXml } from "../src/lib/printer/epson";

const base = { storeName: "模擬店", registrationNumber: "T1234567890123", note: "お品代として", reissue: false, items: [], subtotal: 1100, discount: 0, discountReason: "", total: 1100, taxes: [{ rate: 10, amount: 1100, tax: 100 }], paidAt: 0, method: "現金", reference: "M-abcd1234", staffName: "" };

test("金額を入力した領収書：税率ごとに内消費税を1円未満切り捨てで出し、金額のない税率は出さない", () => {
  assert.deepEqual(manualTaxes(1100, 1080), [{ rate: 10, amount: 1100, tax: 100 }, { rate: 8, amount: 1080, tax: 80 }]);
  assert.deepEqual(manualTaxes(0, 999), [{ rate: 8, amount: 999, tax: 74 }]);
  assert.deepEqual(manualTaxes(1, 0), [{ rate: 10, amount: 1, tax: 0 }]);
  assert.equal(manualReceiptReference("abcdefghijk"), "M-abcdefgh");
});

test("金額を入力した領収書の入力：合計0円・小数・未知の項目は断り、宛名と但し書きは空でよい", () => {
  const staffToken = "a".repeat(64);
  assert.deepEqual(manualReceiptSchema.parse({ staffToken, amount10: 1100, amount8: 0 }), { staffToken, to: "", note: "", amount10: 1100, amount8: 0, method: "", print: false });
  assert.equal(manualReceiptSchema.safeParse({ staffToken, amount10: 0, amount8: 0 }).success, false);
  assert.equal(manualReceiptSchema.safeParse({ staffToken, amount10: 10.5, amount8: 0 }).success, false);
  assert.equal(manualReceiptSchema.safeParse({ staffToken, amount10: 100, amount8: 0, total: 1 }).success, false);
});

test("領収書の宛名：空けたときは「上様」にせず、下線を引いた空欄と「様」を印刷する", () => {
  const blank = receiptXml({ ...base, to: "" }, { columns: 48 });
  assert.ok(!blank.includes("上様"));
  assert.match(blank, /<text lang="ja" smooth="true" dw="true" dh="false" ul="true">(　)+様&#10;<\/text>/);
  assert.match(receiptXml({ ...base, to: "山田商店" }, { columns: 48 }), />山田商店 様&#10;</);
  // 金額を入力した領収書は品目がなく、合計と税率ごとの内消費税を出す。
  assert.match(blank, /10%対象 +¥1,100（内税 ¥100）/);
});
