import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_STORE, storeFieldsSchema, storeSettingsOf, storeSettingsSchema } from "../src/lib/store/domain";
import { jobXml, toStoreInfo, withStore, type PrintJob } from "../src/lib/printer/epson";

const store = { name: "サンプル店", address: ["〒000-0000 東京都架空区見本町1-2-3", "見本ビル2F"], url: "https://example.com", tel: "03-0000-0000", registrationNumber: "T1234567890123", poweredBy: true };

test("店舗の情報の入力：空欄でもよく、URL は https、電話は数字とハイフン、登録番号は T と13桁", () => {
  assert.deepEqual(storeFieldsSchema.parse({ ...store, address: ["", "見本ビル2F", ""] }).address, ["見本ビル2F"], "空の行は詰める");
  assert.ok(storeFieldsSchema.safeParse({ name: "", address: [], url: "", tel: "", registrationNumber: "" }).success, "未設定のままでも保存できる");
  for (const bad of [{ url: "http://example.com" }, { tel: "03-0000-000a" }, { registrationNumber: "1234567890123" }, { registrationNumber: "T123" }, { address: ["1", "2", "3", "4"] }, { name: "あ".repeat(41) }])
    assert.equal(storeFieldsSchema.safeParse({ ...store, ...bad }).success, false, JSON.stringify(bad));
  assert.equal(storeSettingsSchema.safeParse(store).success, false, "保存には担当者のトークンが要る");
  assert.equal(storeSettingsSchema.safeParse({ ...store, staffToken: "a".repeat(64), extra: 1 }).success, false, "知らない項目は受け付けない");
});

test("Firestore の値の読み取り：ないときは空、形の違う値は捨てる", () => {
  assert.deepEqual(storeSettingsOf(undefined), EMPTY_STORE);
  assert.deepEqual(storeSettingsOf({ name: 1, address: ["a", 2, "", "b", "c", "d"], url: "https://example.com" }), { name: "", address: ["a", "b", "c"], url: "https://example.com", tel: "", registrationNumber: "", poweredBy: true });
});

test("印刷の直前に、今の店舗の情報で店名と登録番号を入れる（予約したときの値は使わない）", () => {
  const receipt: PrintJob = { kind: "receipt", data: { storeName: "古い店名", registrationNumber: "T0000000000000", to: "", note: "お品代として", reissue: false, items: [], subtotal: 100, discount: 0, discountReason: "", total: 100, taxes: [{ rate: 10, amount: 100, tax: 9 }], paidAt: 0, method: "現金", reference: "M-1", staffName: "" } };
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
  assert.deepEqual(toStoreInfo(store), { name: "サンプル店", address: store.address, url: "https://example.com", tel: "03-0000-0000" });
});

test("「Powered by SoLaLabs」は既定で印字し、印字しない設定にできる", () => {
  assert.equal(storeSettingsOf(undefined).poweredBy, true);
  assert.equal(storeSettingsOf({ poweredBy: false }).poweredBy, false);
  assert.equal(storeFieldsSchema.parse({ name: "", address: [], url: "", tel: "", registrationNumber: "" }).poweredBy, true, "項目がなければ印字する");
});
