import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CAMPAIGN, campaignConditionText, campaignOf, campaignProductBadge, campaignQualifies, campaignRemaining, campaignSettingsSchema, campaignValidUntil } from "../src/lib/coupons/campaign";

const base = { ...DEFAULT_CAMPAIGN, enabled: true, minTotal: 2000, productIds: ["p1", "p2"], minQuantity: 2 };
const items = (list: [string, number][]) => list.map(([productId, quantity]) => ({ productId, quantity }));

test("購入時の発券：合計が条件以上、または対象の商品を合わせて条件の個数以上で発券する", () => {
  assert.equal(campaignQualifies(base, items([["p9", 1]]), 2000), true, "合計が条件ちょうど");
  assert.equal(campaignQualifies(base, items([["p9", 1]]), 1999), false);
  assert.equal(campaignQualifies(base, items([["p1", 1], ["p2", 1]]), 500), true, "対象の商品を合わせて2個");
  assert.equal(campaignQualifies(base, items([["p1", 1], ["p9", 3]]), 500), false, "対象外の商品は数えない");
  assert.equal(campaignQualifies({ ...base, minTotal: 0 }, items([["p9", 5]]), 99999), false, "合計の条件を使わないときは金額では発券しない");
  assert.equal(campaignQualifies({ ...base, enabled: false }, items([["p1", 5]]), 99999), false, "発券しない設定");
});

test("発券の上限：上限に達したら発券せず、商品カードの案内も出さない。上限なしは残りを出さない", () => {
  const limited = { ...base, limit: 10, issued: 9 };
  assert.equal(campaignRemaining(limited), 1);
  assert.equal(campaignProductBadge(limited, "p1"), "2個で次回使える¥100引きクーポン（残り1枚）");
  assert.equal(campaignQualifies(limited, items([["p1", 2]]), 0), true);
  const full = { ...limited, issued: 10 };
  assert.equal(campaignQualifies(full, items([["p1", 2]]), 99999), false);
  assert.equal(campaignProductBadge(full, "p1"), "");
  assert.equal(campaignRemaining(base), null);
  assert.equal(campaignProductBadge(base, "p1"), "2個で次回使える¥100引きクーポン");
  assert.equal(campaignProductBadge(base, "p9"), "", "対象でない商品");
});

test("設定の入力：有効にするなら条件が要る。金額のクーポンの最大割引額は0にする。保存した値の読み取りは形が違えば発券しない", () => {
  const settings = { enabled: true, minTotal: 0, productIds: [], minQuantity: 2, coupon: { type: "amount", value: 100, maxDiscount: 500, minSubtotal: 0, validDays: 30, note: "" }, limit: 0 };
  assert.equal(campaignSettingsSchema.safeParse(settings).success, false, "条件がない");
  const parsed = campaignSettingsSchema.parse({ ...settings, minTotal: 1000 });
  assert.equal(parsed.coupon.maxDiscount, 0);
  assert.equal(campaignSettingsSchema.safeParse({ ...settings, minTotal: 1000, coupon: { ...settings.coupon, type: "percent", value: 120 } }).success, false);
  assert.deepEqual(campaignOf(undefined), DEFAULT_CAMPAIGN);
  assert.deepEqual(campaignOf({ enabled: "yes" }), DEFAULT_CAMPAIGN);
  assert.equal(campaignOf({ ...parsed, issued: 3 }).issued, 3);
});

test("有効期限と条件の文", () => {
  const now = Date.parse("2026-10-23T12:00:00+09:00");
  assert.equal(campaignValidUntil({ validDays: 1 }, now), "2026-10-23", "1日なら発券した日まで");
  assert.equal(campaignValidUntil({ validDays: 30 }, now), "2026-11-21");
  assert.equal(campaignConditionText(base), "¥2,000以上のお買い上げ、または対象の商品を2個以上お買い上げ");
  assert.equal(campaignConditionText({ ...base, productIds: [] }), "¥2,000以上のお買い上げ");
});
