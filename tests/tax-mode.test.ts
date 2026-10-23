import { test } from "node:test";
import assert from "node:assert/strict";
import { displayPrice, orderAmounts, taxBreakdown, taxModeOf } from "../src/lib/orders/tax";
import { storeFieldsSchema, storeSettingsOf } from "../src/lib/store/domain";
import { receiptXml, ticketXml } from "../src/lib/printer/epson";
import type { OrderItem } from "../src/types/order";

const items: OrderItem[] = [
  { productId: "a", name: "焼きそば", price: 400, quantity: 2, taxRate: 8 },
  { productId: "b", name: "ラムネ", price: 123, quantity: 1, taxRate: 10 },
];

test("内税：合計は小計−割引で、消費税は合計の中に含まれる（今までと同じ）", () => {
  const amounts = orderAmounts(items, 0);
  assert.equal(amounts.subtotal, 923);
  assert.equal(amounts.total, 923);
  assert.deepEqual(amounts.taxes, [{ rate: 8, amount: 800, tax: 59 }, { rate: 10, amount: 123, tax: 11 }]);
  assert.deepEqual(taxBreakdown(items), amounts.taxes, "方式を渡さなければ内税");
});

test("外税：税率ごとに税抜の対象額へ消費税（1円未満切り捨て）を足して合計にする", () => {
  const amounts = orderAmounts(items, 0, "exclusive");
  assert.equal(amounts.subtotal, 923, "小計は税抜");
  // 8%：800 → 64、10%：123 → 12.3 → 12。
  assert.deepEqual(amounts.taxes, [{ rate: 8, amount: 864, tax: 64 }, { rate: 10, amount: 135, tax: 12 }]);
  assert.equal(amounts.tax, 76);
  assert.equal(amounts.total, 999);
});

test("外税の割引：割引は税抜の額から引き、引いたあとの額に消費税をかける", () => {
  const amounts = orderAmounts(items, 100, "exclusive");
  // 割引100円を税率ごとの額で配分（8%：86＋端数1＝87、10%：13）→ 8%：713 → 57、10%：110 → 11。
  assert.equal(amounts.tax, 68);
  assert.equal(amounts.total, 923 - 100 + 68);
});

test("お客様に見せる1点の税込価格（外税は切り捨て）と、店舗情報の方式の読み取り", () => {
  assert.equal(displayPrice(400, 8, "exclusive"), 432);
  assert.equal(displayPrice(123, 10, "exclusive"), 135);
  assert.equal(displayPrice(400, 8, "inclusive"), 400);
  assert.equal(taxModeOf("exclusive"), "exclusive");
  assert.equal(taxModeOf(undefined), "inclusive", "設定がなければ内税");
  assert.equal(storeSettingsOf({}).taxMode, "inclusive");
  assert.equal(storeFieldsSchema.parse({ name: "", address: [], url: "", tel: "", registrationNumber: "" }).taxMode, "inclusive", "足す前の形でも保存できる");
  assert.equal(storeFieldsSchema.safeParse({ name: "", address: [], url: "", tel: "", registrationNumber: "", taxMode: "both" }).success, false);
});

test("外税の印刷：小計（税抜）と消費税を合計の前に出し、税率ごとの行は税抜の対象額と消費税にする", () => {
  const { subtotal, taxes, total } = orderAmounts(items, 0, "exclusive");
  const base = { to: "", note: "", reissue: false, items: [], subtotal, discount: 0, discountReason: "", total, taxes, paidAt: 0, method: "現金", reference: "x", staffCode: "" };
  const xml = receiptXml({ ...base, exclusive: true }, { columns: 48 });
  assert.ok(xml.indexOf("小計（税抜）") < xml.indexOf("消費税") && xml.indexOf("消費税") < xml.indexOf("合計"));
  assert.match(xml, /8%対象（軽減）\s+¥800（消費税 ¥64）/);
  const inclusive = receiptXml({ ...base, ...orderAmounts(items, 0) }, { columns: 48 });
  assert.ok(!inclusive.includes("小計（税抜）"));
  assert.match(inclusive, /（内税 ¥59）/);
  const ticket = ticketXml({ callNumber: "A-01", createdAt: 0, items: [], total, waitMinutes: null, taxes, exclusive: true, subtotal }, { columns: 48 });
  assert.match(ticket, /小計（税抜）/);
  assert.match(ticket, /合計（税込）/);
});
