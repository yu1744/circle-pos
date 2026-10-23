import { test } from "node:test";
import assert from "node:assert/strict";
import { priceCart } from "../src/lib/orders/domain";
import { productSchema } from "../src/lib/products/domain";
import { cartLineFromKey, cartLineKey } from "../src/lib/products/options";
import { planOrderEdit } from "../src/lib/orders/edit";
import { DEFAULT_CAMPAIGN, campaignOf, campaignRulesSaveSchema, matchingCampaignRules } from "../src/lib/coupons/campaign";
import { summarizeSurveys, surveySchema, surveyUrl } from "../src/lib/surveys/domain";
import { customerAlertSchema } from "../src/lib/customer-alerts/domain";

const product = { id: "p", name: "クレープ", price: 400, sortOrder: 0, isAvailable: true, options: [{ id: "choco", name: "チョコレート", price: 0 }, { id: "cream", name: "ホイップ", price: 50 }] };
test("無料・有料オプションはサーバーの商品設定から金額を決め、品目名に残す", () => {
  const items = priceCart([{ productId: "p", optionId: "choco", quantity: 1 }, { productId: "p", optionId: "cream", quantity: 2 }], [product]);
  assert.deepEqual(items.map(item => [item.name, item.price, item.quantity]), [["クレープ（チョコレート）", 400, 1], ["クレープ（ホイップ）", 450, 2]]);
  assert.throws(() => priceCart([{ productId: "p", optionId: "missing", quantity: 1 }], [product]), /オプション/);
  assert.throws(() => priceCart([{ productId: "p", quantity: 1 }, { productId: "p", quantity: 1 }], [product]), /重複/);
  assert.equal(cartLineKey(cartLineFromKey("p:cream")), "p:cream");
});
test("オプション違いの数量も合算して在庫を確認し、編集時も同じ商品の在庫をまとめる", () => {
  const lines = [{ productId: "p", optionId: "choco", quantity: 2 }, { productId: "p", optionId: "cream", quantity: 2 }];
  assert.throws(() => priceCart(lines, [{ ...product, stock: 3 }]), /残り3個/);
  const current = priceCart(lines, [product]);
  const plan = planOrderEdit(current, [{ productId: "p", optionId: "cream", quantity: 3 }], [{ ...product, stock: 0 }]);
  assert.equal(plan.stock.get("p"), 1);
  assert.equal(plan.items[0].price, 450);
  assert.equal(plan.items[0].optionId, "cream");
});
test("オプション設定は無料を受け付け、重複・負数・空名を拒否する", () => {
  const input = { ...product, category: "", imageUrl: "", revision: 0, isHidden: false };
  const { id: _, ...settings } = input;
  assert.ok(productSchema.safeParse(settings).success);
  for (const options of [[{ id: "x", name: "", price: 0 }], [{ id: "x", name: "a", price: -1 }], [product.options[0], product.options[0]]]) assert.equal(productSchema.safeParse({ ...settings, options }).success, false);
});
test("複数条件はそれぞれの金額・対象商品・上限で判定し、同時達成で両方の券を選ぶ", () => {
  const a = { ...DEFAULT_CAMPAIGN, enabled: true, id: "a", name: "Aを2個", productIds: ["a"], minQuantity: 2 };
  const b = { ...DEFAULT_CAMPAIGN, enabled: true, id: "b", name: "Bを3個", productIds: ["b"], minQuantity: 3, coupon: { ...DEFAULT_CAMPAIGN.coupon, value: 200 } };
  const campaign = campaignOf({ rules: [a, b] });
  assert.deepEqual(matchingCampaignRules(campaign, [{ productId: "a", quantity: 2 }, { productId: "b", quantity: 3 }], 1000).map(rule => rule.coupon.value), [100, 200]);
  assert.deepEqual(matchingCampaignRules(campaign, [{ productId: "a", quantity: 1 }, { productId: "b", quantity: 3 }], 1000).map(rule => rule.id), ["b"]);
  assert.equal(matchingCampaignRules(campaignOf({ rules: [{ ...a, limit: 1, issued: 1 }, b] }), [{ productId: "a", quantity: 2 }], 1000).length, 0);
  assert.equal(campaignRulesSaveSchema.safeParse({ staffToken: "a".repeat(64), rules: [{ id: "a", name: "条件", campaign: { enabled: false, minTotal: 0, productIds: [], minQuantity: 2, coupon: DEFAULT_CAMPAIGN.coupon, limit: 0 } }] }).success, true);
});
test("アンケートは学科・評価・理由・長さを検証し、印刷案内のURLを作る", () => {
  const input = { requestId: crypto.randomUUID(), department: "it", rating: 5, comment: "ありがとう" };
  assert.ok(surveySchema.safeParse({ ...input, returnVisit: "yes" }).success, "質問を外す前に開いた画面からの送信も受け付ける");
  assert.ok(surveySchema.safeParse(input).success);
  assert.deepEqual(surveySchema.parse(input).reasons, [], "理由は任意（送られてこなければ空）");
  assert.deepEqual(surveySchema.parse({ ...input, reasons: ["system", "other"], reasonOther: " 呼出が見やすい " }), { ...input, reasons: ["system", "other"], reasonOther: "呼出が見やすい" });
  for (const change of [{ department: undefined }, { department: "other" }, { reasons: ["other"] }, { reasons: ["system", "system"] }, { reasons: ["price"] }, { reasonOther: "書いたが選んでいない" }, { reasons: ["other"], reasonOther: "a".repeat(201) }, { rating: 0 }, { rating: 6 }, { returnVisit: "unknown" }, { comment: "a".repeat(1001) }, { staffToken: "secret" }]) assert.equal(surveySchema.safeParse({ ...input, ...change }).success, false);
  assert.equal(surveyUrl("https://pos.example.com/"), "https://pos.example.com/survey");
  assert.equal(surveyUrl("javascript:bad"), "");
});
test("アンケートの集計：平均・分布・学科別・理由を満足／ふつう／不満に分けて数える", () => {
  const summary = summarizeSurveys([
    { department: "it", rating: 5, reasons: ["system", "products"] }, { department: "it", rating: 4, reasons: ["system"] },
    { department: "game", rating: 2, reasons: ["system", "other"] }, { department: "design", rating: 3 },
    { rating: 1, reasons: ["design"] }, { department: "it", rating: 0 },
  ]);
  assert.equal(summary.count, 5, "満足度が1〜5でない回答は数えない");
  assert.equal(summary.average, 3);
  assert.deepEqual(summary.ratings, [1, 1, 1, 1, 1]);
  assert.deepEqual(summary.departments, [
    { key: "it", count: 2, average: 4.5 }, { key: "design", count: 1, average: 3 }, { key: "game", count: 1, average: 2 },
    { key: "architecture", count: 0, average: null }, { key: "unknown", count: 1, average: 1 },
  ]);
  assert.deepEqual(summary.reasons.find(row => row.key === "system"), { key: "system", total: 3, byGroup: { satisfied: 2, neutral: 0, dissatisfied: 1 } });
  assert.deepEqual(summary.reasons.find(row => row.key === "design"), { key: "design", total: 1, byGroup: { satisfied: 0, neutral: 0, dissatisfied: 1 } });
  const empty = summarizeSurveys([]);
  assert.equal(empty.average, null);
  assert.equal(empty.departments.some(row => row.key === "unknown"), false, "学科なしの回答がなければ行を出さない");
});
test("お客様端末の通知では、端末識別子・長さ・想定外の項目を検証する", () => {
  const input = { action: "report", source: "kiosk", terminalId: crypto.randomUUID(), eventId: crypto.randomUUID(), message: "番号札を印刷できませんでした", callNumber: "A-01" };
  assert.ok(customerAlertSchema.safeParse(input).success);
  for (const change of [{ source: "admin" }, { message: "a".repeat(501) }, { uid: "other" }]) assert.equal(customerAlertSchema.safeParse({ ...input, ...change }).success, false);
});
