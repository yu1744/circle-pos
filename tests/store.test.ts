import { test } from "node:test";
import assert from "node:assert/strict";
import { POWERED_BY } from "../src/lib/printer/powered-by";
import { EMPTY_STORE, storeFieldsSchema, storeSettingsOf, storeSettingsSchema } from "../src/lib/store/domain";
import { jobXml, ticketXml, toStoreInfo, withStore, type PrintJob } from "../src/lib/printer/epson";
import { DEFAULT_PAYMENT_METHODS } from "../src/lib/store/payment-methods";

const store = { name: "サンプル店", seller: "〇〇高校 3年A組", address: ["〒000-0000 東京都架空区見本町1-2-3", "見本ビル2F"], url: "https://example.com", tel: "03-0000-0000", email: "shop@example.com", contact: "模擬店係 山田", registrationNumber: "T1234567890123", taxMode: "inclusive" as const, poweredBy: true, poweredByMessage: "" };

test("店舗の情報の入力：空欄でもよく、URL は https、電話は数字とハイフン、登録番号は T と13桁", () => {
  assert.deepEqual(storeFieldsSchema.parse({ ...store, address: ["", "見本ビル2F", ""] }).address, ["見本ビル2F"], "空の行は詰める");
  assert.ok(storeFieldsSchema.safeParse({ name: "", address: [], url: "", tel: "", registrationNumber: "" }).success, "未設定のままでも保存できる");
  for (const bad of [{ url: "http://example.com" }, { tel: "03-0000-000a" }, { registrationNumber: "1234567890123" }, { registrationNumber: "T123" }, { email: "shop@" }, { email: "shop example.com" }, { contact: "あ".repeat(41) }, { address: ["1", "2", "3", "4"] }, { name: "あ".repeat(41) }])
    assert.equal(storeFieldsSchema.safeParse({ ...store, ...bad }).success, false, JSON.stringify(bad));
  assert.equal(storeSettingsSchema.safeParse(store).success, false, "保存には担当者のトークンが要る");
  assert.equal(storeSettingsSchema.safeParse({ ...store, staffToken: "a".repeat(64), extra: 1 }).success, false, "知らない項目は受け付けない");
});

test("Firestore の値の読み取り：ないときは空、形の違う値は捨てる", () => {
  assert.deepEqual(storeSettingsOf(undefined), EMPTY_STORE);
  assert.deepEqual(storeSettingsOf({ name: 1, address: ["a", 2, "", "b", "c", "d"], url: "https://example.com" }), { name: "", seller: "", address: ["a", "b", "c"], url: "https://example.com", tel: "", email: "", contact: "", registrationNumber: "", taxMode: "inclusive" as const, poweredBy: true, poweredByMessage: "", receiptMessage: "", paymentMethods: DEFAULT_PAYMENT_METHODS, environment: "live" });
});

test("印刷の直前に、今の店舗の情報で店名と登録番号を入れる（予約したときの値は使わない）", () => {
  const receipt: PrintJob = { kind: "receipt", data: { storeName: "古い店名", registrationNumber: "T0000000000000", to: "", note: "お品代として", reissue: false, items: [], subtotal: 100, discount: 0, discountReason: "", total: 100, taxes: [{ rate: 10, amount: 100, tax: 9 }], paidAt: 0, method: "現金", reference: "M-1", staffCode: "" } };
  const filled = withStore(receipt, store);
  assert.equal(filled.kind === "receipt" && filled.data.storeName, "サンプル店");
  assert.equal(filled.kind === "receipt" && filled.data.registrationNumber, "T1234567890123");
  const unregistered = withStore(receipt, { ...store, registrationNumber: "" });
  assert.ok(!jobXml(unregistered, { columns: 48, store: toStoreInfo(store) }).includes("登録番号"), "登録していなければ登録番号を印字しない");
  const report = withStore({ kind: "report", data: { title: "精算レポート", rows: [], printedAt: 0 } }, store);
  assert.equal(report.data.storeName, "サンプル店");
});

test("店舗の情報が何もなければ、末尾の店舗の欄を出さない", () => {
  assert.equal(toStoreInfo(EMPTY_STORE), null);
  assert.deepEqual(toStoreInfo({ ...EMPTY_STORE, name: "サンプル店" }), { name: "サンプル店", address: [], url: "" });
  assert.deepEqual(toStoreInfo(store), { name: "サンプル店", seller: "〇〇高校 3年A組", address: store.address, url: "https://example.com", tel: "03-0000-0000", email: "shop@example.com", contact: "模擬店係 山田" });
  assert.deepEqual(toStoreInfo({ ...EMPTY_STORE, email: "shop@example.com" }), { name: "", address: [], url: "", email: "shop@example.com" }, "メールだけでも出す");
  const xml = jobXml({ kind: "test", data: { storeName: "", requestedAt: 0 } }, { columns: 48, store: toStoreInfo(store) });
  assert.ok(xml.indexOf("サンプル店") < xml.indexOf("〇〇高校 3年A組") && xml.indexOf("〇〇高校 3年A組") < xml.indexOf("〒000-0000"), "店名の下に販売者名");
  assert.ok(xml.indexOf("TEL 03-0000-0000") < xml.indexOf("shop@example.com") && xml.indexOf("shop@example.com") < xml.indexOf("担当 模擬店係 山田"), "電話・メール・URL・担当の順");
});

test("「Powered by SoLaLabs」は既定で印字し、印字しない設定にできる", () => {
  assert.equal(storeSettingsOf(undefined).poweredBy, true);
  assert.equal(storeSettingsOf({ poweredBy: false }).poweredBy, false);
  const old = storeFieldsSchema.parse({ name: "", address: [], url: "", tel: "", registrationNumber: "" });
  assert.equal(old.poweredBy, true, "項目がなければ印字する");
  assert.equal(old.email, "", "担当・メールを足す前の形でも保存できる");
  assert.equal(old.contact, "");
  assert.equal(old.seller, "", "販売者名を足す前の形でも保存できる");
  assert.equal(old.poweredByMessage, "", "Powered by のメッセージを足す前の形でも保存できる");
});

test("Powered by のメッセージは、改行を残して4行・200文字まで。SoLaLabs のロゴのすぐ下に印字する", () => {
  assert.equal(storeFieldsSchema.parse({ ...store, poweredByMessage: "  開発のご依頼は\r\n想空Labsへ  " }).poweredByMessage, "開発のご依頼は\n想空Labsへ");
  for (const bad of ["あ".repeat(201), "1\n2\n3\n4\n5", "ベル\x07"]) assert.equal(storeFieldsSchema.safeParse({ ...store, poweredByMessage: bad }).success, false, JSON.stringify(bad));
  const xml = jobXml({ kind: "test", data: { storeName: "", requestedAt: 0 } }, { columns: 48, poweredBy: { ...POWERED_BY, message: "開発のご依頼は想空Labsへ" } });
  assert.ok(xml.indexOf("Powered by") < xml.indexOf("開発のご依頼は想空Labsへ") && xml.indexOf("開発のご依頼は想空Labsへ") < xml.indexOf(POWERED_BY.address[0]), "ロゴの下・住所の上");
  assert.ok(!jobXml({ kind: "test", data: { storeName: "", requestedAt: 0 } }, { columns: 48, poweredBy: POWERED_BY }).includes("開発のご依頼"), "空なら何も足さない");
});

test("下部メッセージは改行を保存し、長すぎる文章・行数・制御文字を拒否する", () => {
  assert.equal(storeFieldsSchema.parse({ ...store, receiptMessage: "  ありがとう\r\nまたお越しください  " }).receiptMessage, "ありがとう\nまたお越しください");
  for (const receiptMessage of ["あ".repeat(301), Array(7).fill("あ").join("\n"), "abc\x1b"]) assert.equal(storeFieldsSchema.safeParse({ ...store, receiptMessage }).success, false);
  assert.equal(storeSettingsOf({ receiptMessage: "ありがとう" }).receiptMessage, "ありがとう");
});

test("店舗名がなくても下部メッセージを改行して安全に印字し、空欄では追加しない", () => {
  const message = "ありがとう<&>\nまたお越しください";
  const ticket = { callNumber: "A-01", createdAt: 0, items: [], waitMinutes: null };
  const xml = ticketXml(ticket, { store: toStoreInfo({ ...EMPTY_STORE, receiptMessage: message }), poweredBy: null });
  assert.ok(xml.includes("ありがとう&lt;&amp;&gt;"));
  assert.ok(xml.includes("またお越しください"));
  assert.ok(xml.indexOf("またお越しください") < xml.indexOf("<cut"));
  assert.ok(!ticketXml(ticket).includes("またお越しください"));
});

test("調理なしの番号札は待ち時間を出さず、レジでの受け取りを案内する", () => {
  const xml = ticketXml({ callNumber: "A-01", createdAt: 0, items: [], waitMinutes: 12, ready: true });
  assert.ok(xml.includes("商品をお渡しできます"));
  assert.ok(!xml.includes("調理完了まで"));
  assert.ok(!xml.includes("番号が呼ばれたら"));
});

test("表示する決済方法は選択・全解除でき、未設定は従来どおり全マーク", () => {
  assert.deepEqual(storeFieldsSchema.parse({ ...store, paymentMethods: ["visa", "suica"] }).paymentMethods, ["visa", "suica"]);
  assert.deepEqual(storeSettingsOf({ paymentMethods: [] }).paymentMethods, []);
  assert.deepEqual(storeSettingsOf({ paymentMethods: ["visa", "unknown", "visa"] }).paymentMethods, ["visa"]);
  assert.deepEqual(storeSettingsOf(undefined).paymentMethods, DEFAULT_PAYMENT_METHODS);
  for (const paymentMethods of [["unknown"], ["visa", "visa"], "visa"]) assert.equal(storeFieldsSchema.safeParse({ ...store, paymentMethods }).success, false);
});

test("環境の表示は dev のときだけ開発環境で、未設定・知らない値は本番として扱う", () => {
  assert.equal(storeSettingsOf(undefined).environment, "live");
  assert.equal(storeSettingsOf({ environment: "dev" }).environment, "dev");
  assert.equal(storeSettingsOf({ environment: "staging" }).environment, "live");
  assert.equal(storeFieldsSchema.parse(store).environment, "live", "送られてこなければ本番");
  assert.equal(storeFieldsSchema.parse({ ...store, environment: "dev" }).environment, "dev");
  assert.equal(storeFieldsSchema.safeParse({ ...store, environment: "staging" }).success, false);
});
