import { z } from "zod";
import { staffTokenSchema } from "@/lib/staff/domain";
import { businessDate } from "@/lib/orders/domain";
import { couponLabel } from "./domain";

/**
 * 購入時のクーポン発券（settings/couponCampaign）。条件を満たした注文に、番号札に続けてクーポンを1枚印刷する。
 * 条件は「合計が minTotal 円以上」と「対象の商品（productIds）を合わせて minQuantity 個以上」のどちらか（使う方だけ設定する）。
 * limit は発券の上限枚数（0 は上限なし）。issued は発券した枚数で、上限に達したら発券しない。
 */
export type CampaignCoupon = { type: "amount" | "percent"; value: number; maxDiscount: number; minSubtotal: number; validDays: number; note: string };
export type CouponCampaign = { enabled: boolean; minTotal: number; productIds: string[]; minQuantity: number; coupon: CampaignCoupon; limit: number; issued: number; rules?: CampaignRule[] };
export type CampaignRule = Omit<CouponCampaign, "rules"> & { id: string; name: string };
export const CAMPAIGN_MAX_PRODUCTS = 50;
export const DEFAULT_CAMPAIGN: CouponCampaign = {
  enabled: false, minTotal: 0, productIds: [], minQuantity: 2,
  coupon: { type: "amount", value: 100, maxDiscount: 0, minSubtotal: 0, validDays: 30, note: "" },
  limit: 0, issued: 0,
};

const yen = z.number().int().min(0).max(1_000_000);
export const campaignSettingsSchema = z.object({
  enabled: z.boolean(),
  minTotal: yen,
  productIds: z.array(z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)).max(CAMPAIGN_MAX_PRODUCTS),
  minQuantity: z.number().int().min(1).max(99),
  coupon: z.object({
    type: z.enum(["amount", "percent"]), value: z.number().int().min(1).max(100_000), maxDiscount: yen, minSubtotal: yen,
    validDays: z.number().int().min(1).max(365), note: z.string().trim().max(40),
  }).strict().refine(c => c.type === "amount" || c.value <= 100, { message: "割引率は100%以下で入力してください。" })
    .transform(c => c.type === "amount" ? { ...c, maxDiscount: 0 } : c),
  limit: z.number().int().min(0).max(100_000),
}).strict().refine(c => !c.enabled || c.minTotal > 0 || c.productIds.length > 0, { message: "発券する条件（合計金額か対象の商品）を1つ以上入れてください。" });
export const campaignSaveSchema = z.object({ staffToken: staffTokenSchema, campaign: campaignSettingsSchema, resetIssued: z.boolean().default(false) }).strict();
export type CampaignSettings = z.infer<typeof campaignSettingsSchema>;
// strictな既存スキーマにid/nameを渡さず、各部分を個別に検証する。
export const campaignRulesSaveSchema = z.object({ staffToken: staffTokenSchema, rules: z.array(z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/), name: z.string().trim().min(1).max(50),
  campaign: campaignSettingsSchema,
}).strict()).max(10).refine(rules => new Set(rules.map(rule => rule.id)).size === rules.length, "条件のIDが重複しています。"), resetIssuedIds: z.array(z.string()).max(10).default([]) }).strict();
export function campaignRules(campaign: CouponCampaign): CampaignRule[] {
  if (campaign.rules) return campaign.rules;
  const { rules: _, ...legacy } = campaign;
  return [{ ...legacy, id: "legacy", name: "条件1" }];
}
export function matchingCampaignRules(campaign: CouponCampaign, items: { productId: string; quantity: number }[], total: number) {
  return campaignRules(campaign).filter(rule => campaignQualifies(rule, items, total));
}

/** Firestore の値から読み取る（ないとき・形が違うときは発券しない設定にする）。 */
export function campaignOf(data: Record<string, unknown> | undefined): CouponCampaign {
  if (Array.isArray(data?.rules)) {
    const rules = data.rules.flatMap((raw: Record<string, unknown>) => {
      if (!raw || typeof raw !== "object") return [];
      const { id, name, issued, ...values } = raw;
      const result = campaignSettingsSchema.safeParse(values);
      return result.success && typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && typeof name === "string" ? [{ ...result.data, id, name, issued: typeof issued === "number" && issued >= 0 ? issued : 0 }] : [];
    }).slice(0, 10);
    return { ...DEFAULT_CAMPAIGN, enabled: rules.some(rule => rule.enabled), rules };
  }
  const parsed = campaignSettingsSchema.safeParse({ enabled: data?.enabled, minTotal: data?.minTotal, productIds: data?.productIds, minQuantity: data?.minQuantity, coupon: data?.coupon, limit: data?.limit });
  if (!parsed.success) return DEFAULT_CAMPAIGN;
  return { ...parsed.data, issued: typeof data?.issued === "number" && data.issued >= 0 ? data.issued : 0 };
}
/** 残りの発券枚数（上限なしは null）。 */
export const campaignRemaining = (campaign: CouponCampaign) => campaign.limit > 0 ? Math.max(0, campaign.limit - campaign.issued) : null;
/** いま発券できるか（有効で、上限に達していない）。 */
export const campaignActive = (campaign: CouponCampaign) => campaign.enabled && campaignRemaining(campaign) !== 0;

/** 注文が発券の条件を満たすか。items は数量と商品ID、total は注文の合計（税込）。 */
export function campaignQualifies(campaign: CouponCampaign, items: { productId: string; quantity: number }[], total: number) {
  if (!campaignActive(campaign)) return false;
  if (campaign.minTotal > 0 && total >= campaign.minTotal) return true;
  if (!campaign.productIds.length) return false;
  const targets = new Set(campaign.productIds);
  return items.filter(i => targets.has(i.productId)).reduce((sum, i) => sum + i.quantity, 0) >= campaign.minQuantity;
}
/** 発券するクーポンの有効期限（発券した日を1日目として validDays 日目まで。日本時間の日付）。 */
export const campaignValidUntil = (coupon: Pick<CampaignCoupon, "validDays">, now: number) => businessDate(new Date(now + (coupon.validDays - 1) * 86_400_000));
/** お客様に見せる条件の文（例：¥2,000以上のお買い上げ、または対象の商品を2個以上で）。 */
export function campaignConditionText(campaign: Pick<CouponCampaign, "minTotal" | "productIds" | "minQuantity">) {
  const parts = [campaign.minTotal > 0 ? `¥${campaign.minTotal.toLocaleString("ja-JP")}以上のお買い上げ` : "", campaign.productIds.length ? `対象の商品を${campaign.minQuantity}個以上お買い上げ` : ""].filter(Boolean);
  return parts.join("、または");
}
/** 商品カードに出す短い案内（その商品が対象のときだけ。発券できないときは空）。 */
export function campaignProductBadge(campaign: CouponCampaign, productId: string): string {
  if (campaign.rules) return campaign.rules.map(rule => campaignProductBadge(rule, productId)).filter(Boolean).join(" ／ ");
  if (!campaignActive(campaign) || !campaign.productIds.includes(productId)) return "";
  const remaining = campaignRemaining(campaign);
  return `${campaign.minQuantity}個で次回使える${couponLabel(campaign.coupon)}クーポン${remaining === null ? "" : `（残り${remaining}枚）`}`;
}
