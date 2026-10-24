import { test } from "node:test";
import assert from "node:assert/strict";
import { drawPrize, lotterySettingsSchema, type LotterySettings } from "../src/lib/lottery/domain";
import { couponsXml } from "../src/lib/printer/epson";
import { couponLabel } from "../src/lib/coupons/domain";
const settings: LotterySettings = { enabled: true, validDays: 1, prizes: [{ id: "drink", name: "無料商品", type: "product", productId: "drink", probability: 5, value: 0 }, { id: "discount", name: "100円券", type: "amount", probability: 10, value: 100 }] };
test("抽選は確率区間の境界を正しく扱い、残りは外れ・1回に景品は1つ", () => {
  for (const roll of [0, 499]) assert.equal(drawPrize(settings, roll)?.id, "drink");
  for (const roll of [500, 1499]) assert.equal(drawPrize(settings, roll)?.id, "discount");
  for (const roll of [1500, 9999]) assert.equal(drawPrize(settings, roll), null);
  assert.equal(drawPrize({ ...settings, enabled: false }, 0), null);
  for (const roll of [-1, 10000, 0.1, NaN]) assert.throws(() => drawPrize(settings, roll));
  const counts = new Map<string, number>(); for (let i = 0; i < 10000; i++) { const id = drawPrize(settings, i)?.id ?? "lose"; counts.set(id, (counts.get(id) ?? 0) + 1); }
  assert.equal(counts.get("drink"), 500); assert.equal(counts.get("discount"), 1000); assert.equal(counts.get("lose"), 8500);
});
test("抽選設定は確率合計100%超・ID重複・景品なし・不正な景品を拒否する", () => {
  assert.ok(lotterySettingsSchema.safeParse(settings).success);
  for (const prizes of [[], [settings.prizes[0], settings.prizes[0]], [{ ...settings.prizes[0], probability: 0 }], [{ ...settings.prizes[0], productId: undefined }], [{ ...settings.prizes[1], type: "percent", value: 101 }], [{ ...settings.prizes[0], probability: 95 }, settings.prizes[1]]]) assert.equal(lotterySettingsSchema.safeParse({ ...settings, prizes }).success, false);
});
test("購入時発券と抽選券は、この会計での利用可否を2倍サイズで大きく印字する", () => {
  const base = { label: "100円引き", note: "", validUntil: "2026-10-25", codes: ["CPN-AAAA-BBBB-CCCC"] };
  assert.match(couponsXml({ ...base, nextVisit: true }), /<text width="2" height="2" em="true">この会計では[^<]*使用できません/);
  assert.match(couponsXml({ ...base, immediate: true }), /<text width="2" height="2" em="true">この会計で[^<]*使用できます/);
  assert.doesNotMatch(couponsXml(base), /この会計/);
  assert.equal(couponLabel({ type: "product", value: 0, productName: "ラムネ" }), "ラムネ1点無料");
});
