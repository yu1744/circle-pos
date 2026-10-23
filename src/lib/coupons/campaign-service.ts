import "server-only";
import { randomBytes } from "node:crypto";
import type { Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { audit } from "@/lib/audit/service";
import { requirePermission } from "@/lib/permissions/service";
import { enqueue } from "@/lib/printer/service";
import { campaignOf, campaignQualifies, campaignRules, campaignRulesSaveSchema, campaignSaveSchema, campaignValidUntil, type CouponCampaign } from "./campaign";
import { couponCode, couponExpireAt, couponLabel, couponPrintCondition } from "./domain";

const ref = () => firebaseAdmin().db.collection("settings").doc("couponCampaign");
/** トランザクション内では、ほかの読み取りと同じく書き込みより前に呼ぶ。 */
export async function readCampaign(tx?: Transaction) {
  const doc = tx ? await tx.get(ref()) : await ref().get();
  return campaignOf(doc.data());
}

/** 購入時の発券の設定を保存する（既定は責任者のみ。権限タブで切り替えられる）。resetIssued で発券した枚数を0に戻せる（上限を数え直すとき）。操作ログに残す。 */
export async function saveCampaign(uid: string, input: unknown) {
  if (input && typeof input === "object" && "rules" in input) {
    const data = campaignRulesSaveSchema.parse(input);
    const { db } = firebaseAdmin();
    return db.runTransaction(async tx => {
      const current = await readCampaign(tx);
      const staff = await requirePermission(tx, data.staffToken, "couponCampaign");
      const before = new Map(campaignRules(current).map(rule => [rule.id, rule]));
      const rules = data.rules.map(rule => ({ ...rule.campaign, id: rule.id, name: rule.name, issued: data.resetIssuedIds.includes(rule.id) ? 0 : before.get(rule.id)?.issued ?? 0 }));
      tx.set(ref(), { rules, updatedAt: Date.now(), updatedBy: uid, updatedStaffName: staff.staffName });
      audit(tx, "coupon.campaign", { uid, ...staff, target: { type: "settings", id: "couponCampaign" }, details: { conditions: rules.map(rule => rule.name).join("、"), count: rules.length } });
      return { ok: true };
    });
  }
  const { staffToken, campaign, resetIssued } = campaignSaveSchema.parse(input);
  const { db } = firebaseAdmin();
  return db.runTransaction(async tx => {
    const current = await readCampaign(tx);
    const staff = await requirePermission(tx, staffToken, "couponCampaign");
    const issued = resetIssued ? 0 : current.issued;
    tx.set(ref(), { ...campaign, issued, updatedAt: Date.now(), updatedBy: uid, updatedStaffName: staff.staffName });
    audit(tx, "coupon.campaign", { uid, ...staff, target: { type: "settings", id: "couponCampaign" }, details: { enabled: campaign.enabled, minTotal: campaign.minTotal, products: campaign.productIds.length, minQuantity: campaign.minQuantity, coupon: couponLabel(campaign.coupon), limit: campaign.limit, issued: `${current.issued} → ${issued}` } });
    return { ok: true };
  });
}

/**
 * 注文のときに、購入時のクーポンを発券する準備（番号札の prepareTicket と同じく、読み取りを先に済ませる）。
 * 返す issue は、注文が条件を満たし、番号札を印刷するときだけクーポンを作って印刷を予約する（券のないクーポンを作らないため）。
 */
export async function prepareCampaignCoupon(tx: Transaction) {
  const { db } = firebaseAdmin();
  const campaign = await readCampaign(tx);
  if (!campaign.enabled) return { campaign, issue: () => [] as { code: string; label: string }[] };
  // 券に「一部対象外」と添えるため、対象外の商品があるかもここで読む。
  const excluded = !(await tx.get(db.collection("products").where("couponExcluded", "==", true).limit(1))).empty;
  return {
    campaign,
    issue: (order: { id: string; callNumber: string; items: { productId: string; quantity: number }[]; total: number; uid: string }) => {
      const rules = campaignRules(campaign);
      const matched = rules.filter(rule => campaignQualifies(rule, order.items, order.total));
      const coupons = matched.map(rule => issueCampaignCoupon(tx, rule, excluded, order));
      if (matched.length) {
        if (campaign.rules) tx.update(ref(), { rules: rules.map(rule => matched.some(match => match.id === rule.id) ? { ...rule, issued: rule.issued + 1 } : rule) });
        else tx.update(ref(), { issued: campaign.issued + 1 });
      }
      return coupons;
    },
  };
}

function issueCampaignCoupon(tx: Transaction, campaign: CouponCampaign, excluded: boolean, order: { id: string; callNumber: string; total: number; uid: string }) {
  const { db } = firebaseAdmin();
  const now = Date.now(), code = couponCode(randomBytes(12)), { coupon } = campaign;
  const validUntil = campaignValidUntil(coupon, now), label = couponLabel(coupon);
  tx.create(db.collection("coupons").doc(code), {
    type: coupon.type, value: coupon.value, note: coupon.note, validUntil, minSubtotal: coupon.minSubtotal, maxDiscount: coupon.maxDiscount,
    status: "active", issuedAt: now, issuedBy: order.uid, issuedStaffName: "購入時の自動発券", issuedOrderId: order.id, issuedCallNumber: order.callNumber,
    usedAt: null, orderId: null, callNumber: null, expireAt: couponExpireAt({ validUntil }),
  });
  enqueue(tx, { kind: "coupons", data: { label, note: coupon.note, validUntil, condition: couponPrintCondition(coupon, excluded), nextVisit: true, codes: [code] } }, order.id);
  audit(tx, "coupon.campaign-issue", { uid: order.uid, target: { type: "coupon", id: code, label }, details: { order: order.callNumber, total: order.total, issued: campaign.issued + 1, limit: campaign.limit } });
  return { code, label };
}
