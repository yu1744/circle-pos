import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_STORE } from "../src/lib/store/domain";
import { manualReceiptReference, manualReceiptSchema, manualTaxes } from "../src/lib/receipts/domain";
import { jobFromStored, jobXml, receiptLandscapeXml, receiptXml, saleReceiptXml, storedJobData, withStore } from "../src/lib/printer/epson";

const base = { storeName: "模擬店", registrationNumber: "T1234567890123", note: "お品代として", reissue: false, items: [], subtotal: 1100, discount: 0, discountReason: "", total: 1100, taxes: [{ rate: 10, amount: 1100, tax: 100 }], paidAt: 0, method: "現金", reference: "M-abcd1234", staffCode: "" };

test("金額を入力した領収書：税率ごとに内消費税を1円未満切り捨てで出し、金額のない税率は出さない", () => {
  assert.deepEqual(manualTaxes(1100, 1080), [{ rate: 10, amount: 1100, tax: 100 }, { rate: 8, amount: 1080, tax: 80 }]);
  assert.deepEqual(manualTaxes(0, 999), [{ rate: 8, amount: 999, tax: 74 }]);
  assert.deepEqual(manualTaxes(1, 0), [{ rate: 10, amount: 1, tax: 0 }]);
  assert.equal(manualReceiptReference("abcdefghijk"), "M-abcdefgh");
});

test("金額を入力した領収書の入力：合計0円・小数・未知の項目は断り、宛名と但し書きは空でよい", () => {
  const staffToken = "a".repeat(64);
  assert.deepEqual(manualReceiptSchema.parse({ staffToken, amount10: 1100, amount8: 0 }), { staffToken, to: "", note: "", amount10: 1100, amount8: 0, method: "", print: false, layout: "roll" });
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

test("横型の領収書：レシート紙に90度回して印字し（ページモード）、宛名・金額・内訳・発行者を入れる", () => {
  const store = { name: "サンプル店", address: ["〒000-0000 東京都架空区見本町1-2-3"], url: "https://example.com" };
  const xml = receiptLandscapeXml({ ...base, layout: "landscape", to: "" }, { columns: 48, store });
  assert.match(xml, /^<epos-print[^>]*><page><area x="0" y="0" width="576" height="1200"\/><direction dir="bottom_to_top"\/>/);
  assert.match(xml, /<\/page><feed line="2"\/><cut type="feed"\/><\/epos-print>$/);
  for (const text of ["領 収 書", "No. M-abcd1234", "様", "¥1,100-", "但し お品代として", "上記正に領収いたしました", "10%対象 ¥1,100  消費税 ¥100", "お支払い 現金", "サンプル店", "〒000-0000 東京都架空区見本町1-2-3", "登録番号 T1234567890123"]) assert.ok(xml.includes(`>${text}</text>`), text);
  assert.ok(!xml.includes("上様"), "宛名を空けたときは上様にしない");
  assert.ok(!xml.includes("印紙"), "税抜5万円未満は印紙の枠を出さない");
  for (const match of xml.matchAll(/<position x="(\d+)" y="(\d+)"\/>/g)) { assert.ok(Number(match[1]) < 1200 && Number(match[2]) < 576, match[0]); }
  // 税抜5万円以上は収入印紙の枠を出す（税込55,000円 → 税抜50,000円）。
  const big = receiptLandscapeXml({ ...base, layout: "landscape", to: "山田商店", total: 55000, subtotal: 55000, taxes: [{ rate: 10, amount: 55000, tax: 5000 }] }, { columns: 48 });
  assert.ok(big.includes(">収入</text>") && big.includes(">印紙</text>"));
  assert.ok(big.includes(">山田商店</text>"));
});

test("横型の領収書は印刷予約から横型で出し、58mm 紙ではふつうのレシートの形で出す", () => {
  const job = { kind: "receipt" as const, data: { ...base, to: "", layout: "landscape" as const } };
  const stored = jobFromStored(job.kind, storedJobData(job) as Record<string, unknown>);
  assert.match(jobXml(stored, { columns: 48 }), /<direction dir="bottom_to_top"\/>/);
  assert.ok(!jobXml(stored, { columns: 35 }).includes("<page>"));
  assert.ok(!jobXml({ kind: "receipt", data: { ...base, to: "" } }, { columns: 48 }).includes("<page>"), "指定がなければ縦");
});

test("登録番号は設定しているときだけ印字する（適格請求書発行事業者でなければ番号を書けないため）", () => {
  const none = { ...base, registrationNumber: "" };
  assert.ok(!receiptXml({ ...none, to: "" }, { columns: 48 }).includes("登録番号"));
  assert.ok(!receiptLandscapeXml({ ...none, to: "", layout: "landscape" }, { columns: 48 }).includes("登録番号"));
  assert.ok(receiptXml({ ...base, to: "" }, { columns: 48 }).includes("登録番号 T1234567890123"));
});

test("レシート（お買上げ明細）：品目・合計・税率ごとの内税・お支払い・お預かりとお釣りを入れ、宛名と但し書きは入れない", () => {
  const sale = { reissue: false, items: [{ name: "焼きそば", quantity: 2, amount: 800, reduced: true }], subtotal: 800, discount: 0, discountReason: "", total: 800, taxes: [{ rate: 8, amount: 800, tax: 59 }, { rate: 10, amount: 0, tax: 0 }], paidAt: 0, method: "現金", received: 1000, reference: "A-01／abc", staffCode: "0002" };
  const xml = saleReceiptXml(sale, { columns: 48 });
  for (const text of ["焼きそば ※ ×2", "8%対象（軽減）", "お預かり", "¥1,000", "お釣り", "¥200", "担当", "0002"]) assert.ok(xml.includes(text), text);
  assert.match(xml, /> +レシート +&#10;/);
  assert.ok(!xml.includes("10%対象"), "対象額のない税率は出さない");
  assert.ok(!xml.includes("様") && !xml.includes("但し"), "宛名・但し書きはない");
  assert.ok(!saleReceiptXml({ ...sale, received: undefined }, { columns: 48 }).includes("お釣り"), "受け取った額が分からなければお釣りを出さない");
  assert.match(saleReceiptXml({ ...sale, reissue: true }, { columns: 48 }), /レシート（再発行）/);
  const filled = withStore({ kind: "sale", data: sale }, { ...EMPTY_STORE, name: "サンプル店", registrationNumber: "T1234567890123" });
  assert.ok(jobXml(filled, { columns: 48 }).includes("登録番号 T1234567890123"), "登録番号は印刷するときに入れる");
});
