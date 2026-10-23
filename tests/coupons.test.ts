import { test } from "node:test";
import assert from "node:assert/strict";
import { COUPON_ALPHABET, COUPON_EXCLUDED_NOTE, couponCode, couponCodeFromQr, couponCondition, couponDiscount, couponPrintCondition, couponExpireAt, couponIssueSchema, couponLabel, couponState } from "../src/lib/coupons/domain";
import { couponsXml } from "../src/lib/printer/epson";

test("クーポンのコードは CPN-XXXX-XXXX-XXXX で、読み間違えやすい文字を使わない", () => {
  const code = couponCode(new Uint8Array(Array.from({ length: 12 }, (_, i) => i * 37)));
  assert.match(code, /^CPN-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.ok(![...code.slice(4).replace(/-/g, "")].some(c => "01ILO".includes(c)));
  assert.equal(COUPON_ALPHABET.length, 31);
});
test("QR リーダーで読んだ文字からクーポンのコードを取り出す。番号札や呼出番号はクーポンではない", () => {
  assert.equal(couponCodeFromQr("CPN-ABCD-EFGH-JKMN"), "CPN-ABCD-EFGH-JKMN");
  assert.equal(couponCodeFromQr(" cpn-abcd-efgh-jkmn\n"), "CPN-ABCD-EFGH-JKMN", "小文字で届いても大文字にそろえる");
  assert.equal(couponCodeFromQr("CPNABCDEFGHJKMN"), "CPN-ABCD-EFGH-JKMN");
  for (const text of ["A-09", "09", "https://pos.example.com/wait/A-09-KRCabc", "CPN-ABC"]) assert.equal(couponCodeFromQr(text), null, text);
});
test("割引の表示・有効期限・自動で消す日時", () => {
  assert.equal(couponLabel({ type: "amount", value: 1000 }), "¥1,000引き");
  assert.equal(couponLabel({ type: "percent", value: 10 }), "10%引き");
  const end = Date.parse("2026-10-25T00:00:00+09:00") + 86_400_000;
  assert.equal(couponState({ status: "active", validUntil: "2026-10-25" }, end - 1), "active", "有効期限の日の終わりまで使える");
  assert.equal(couponState({ status: "active", validUntil: "2026-10-25" }, end), "expired");
  assert.equal(couponState({ status: "used", validUntil: "2026-10-25" }, 0), "used");
  assert.equal(couponExpireAt({ validUntil: "2026-10-25" }).getTime(), end + 30 * 86_400_000, "未使用は有効期限から30日後");
  assert.equal(couponExpireAt({ validUntil: "2026-10-25" }, 1_000).getTime(), 1_000 + 30 * 86_400_000, "使用済みは使った日から30日後");
});
test("発行の入力は、値・枚数・割引率の上限を確かめる", () => {
  const base = { staffToken: "a".repeat(64), type: "amount", value: 100, count: 10, validUntil: "2026-10-25", note: "" };
  assert.equal(couponIssueSchema.safeParse(base).success, true);
  for (const change of [{ value: 0 }, { count: 0 }, { count: 101 }, { type: "percent", value: 101 }, { validUntil: "10/25" }, { staffToken: undefined }])
    assert.equal(couponIssueSchema.safeParse({ ...base, ...change }).success, false, JSON.stringify(change));
});
test("クーポン券は1枚ごとに割引・有効期限・QR・コードを入れて切る", () => {
  const xml = couponsXml({ storeName: "模擬店", label: "¥100引き", note: "2日目来場特典", validUntil: "2026-10-25", codes: ["CPN-AAAA-BBBB-CCCC", "CPN-DDDD-EEEE-FFFF"] }, { columns: 48 });
  assert.equal(xml.match(/<cut type="feed"\/>/g)?.length, 2, "2枚なら2回切る");
  assert.match(xml, /<text width="3" height="3" em="true">¥100引き&#10;/);
  assert.match(xml, /有効期限 2026\/10\/25 まで/);
  assert.match(xml, /<symbol type="qrcode_model_2" level="level_m" width="6">CPN-AAAA-BBBB-CCCC<\/symbol>/);
  assert.match(xml, /2 \/ 2/);
});
test("最低購入金額は、指定しなければ条件なし（0）で、券と一覧に条件の文を出す", () => {
  const base = { staffToken: "a".repeat(64), type: "amount", value: 100, count: 1, validUntil: "2026-10-25", note: "" };
  assert.equal((couponIssueSchema.parse(base) as { minSubtotal: number }).minSubtotal, 0);
  assert.equal((couponIssueSchema.parse({ ...base, minSubtotal: 1000 }) as { minSubtotal: number }).minSubtotal, 1000);
  assert.equal(couponIssueSchema.safeParse({ ...base, minSubtotal: -1 }).success, false);
  assert.equal(couponCondition({ minSubtotal: 1000 }), "¥1,000以上のお買い上げで使えます");
  assert.equal(couponCondition({ minSubtotal: 0 }), "");
  assert.equal(couponCondition({}), "", "条件を入れる前に発行したクーポン");
  const xml = couponsXml({ storeName: "", label: "¥100引き", note: "", validUntil: "2026-10-25", condition: couponCondition({ minSubtotal: 1000 }), codes: ["CPN-AAAA-BBBB-CCCC"] }, { columns: 48 });
  assert.match(xml, /¥1,000以上のお買い上げで使えます/);
});
test("購入時に発券した券には、今回のお会計には使えず次回以降に使えることを入れる", () => {
  const base = { storeName: "", label: "¥100引き", note: "", validUntil: "2026-10-25", codes: ["CPN-AAAA-BBBB-CCCC"] };
  assert.match(couponsXml({ ...base, nextVisit: true }, { columns: 48 }), /次回以降のお買い上げでご利用ください/);
  assert.doesNotMatch(couponsXml(base, { columns: 48 }), /次回以降/, "手で発行した券には入れない");
});

test("クーポンの割引額：対象の品目の合計にかけ、率のクーポンは最大割引額までにする", () => {
  assert.equal(couponDiscount(1000, { type: "percent", value: 10 }), 100);
  assert.equal(couponDiscount(9999, { type: "percent", value: 10 }), 999, "1円未満切り捨て");
  assert.equal(couponDiscount(10000, { type: "percent", value: 20, maxDiscount: 500 }), 500, "最大割引額で止める");
  assert.equal(couponDiscount(2000, { type: "percent", value: 20, maxDiscount: 500 }), 400, "上限より小さいときはそのまま");
  assert.equal(couponDiscount(10000, { type: "percent", value: 20, maxDiscount: 0 }), 2000, "0は上限なし");
  assert.equal(couponDiscount(300, { type: "amount", value: 500 }), 300, "金額は対象の合計まで");
  assert.equal(couponDiscount(0, { type: "amount", value: 500 }), 0, "対象の品目がなければ割り引かない");
  assert.equal(couponLabel({ type: "percent", value: 20, maxDiscount: 1000 }), "20%引き（最大¥1,000）");
  assert.equal(couponLabel({ type: "percent", value: 20, maxDiscount: 0 }), "20%引き");
});

test("最大割引額は率のクーポンだけに保存する（金額のクーポンでは0にする）", () => {
  const base = { staffToken: "a".repeat(64), value: 20, count: 1, validUntil: "2026-10-25", note: "" };
  assert.equal(couponIssueSchema.parse({ ...base, type: "percent", maxDiscount: 500 }).maxDiscount, 500);
  assert.equal(couponIssueSchema.parse({ ...base, type: "amount", maxDiscount: 500 }).maxDiscount, 0);
  assert.equal(couponIssueSchema.parse({ ...base, type: "percent" }).maxDiscount, 0, "指定しなければ上限なし");
  assert.equal(couponIssueSchema.safeParse({ ...base, type: "percent", maxDiscount: -1 }).success, false);
});

test("クーポン券：対象外の商品があるときは「一部、クーポンの対象外の商品があります」と印刷する", () => {
  assert.equal(couponPrintCondition({ minSubtotal: 0 }, false), "");
  assert.equal(couponPrintCondition({ minSubtotal: 0 }, true), COUPON_EXCLUDED_NOTE);
  assert.equal(couponPrintCondition({ minSubtotal: 1000 }, true), `${couponCondition({ minSubtotal: 1000 })}\n${COUPON_EXCLUDED_NOTE}`);
  const xml = couponsXml({ label: "10%引き", note: "", validUntil: "2026-10-25", condition: couponPrintCondition({ minSubtotal: 0 }, true), codes: ["CPN-AAAA-BBBB-CCCC"] }, { columns: 48 });
  assert.ok(xml.includes(COUPON_EXCLUDED_NOTE));
});
