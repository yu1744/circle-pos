import "server-only";
import { randomBytes, randomInt } from "node:crypto";
import type { Transaction } from "firebase-admin/firestore";
import { HttpError } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { requirePermission } from "@/lib/permissions/service";
import { audit } from "@/lib/audit/service";
import { enqueue } from "@/lib/printer/service";
import { couponCode, couponExpireAt } from "@/lib/coupons/domain";
import { businessDate } from "@/lib/orders/domain";
import { drawPrize, EMPTY_LOTTERY, lotterySettingsSchema, lotterySaveSchema } from "./domain";
const ref = () => firebaseAdmin().db.collection("settings").doc("lottery");
export async function saveLottery(uid: string, input: unknown) {
  const { staffToken, ...settings } = lotterySaveSchema.parse(input);
  const { db } = firebaseAdmin();
  return db.runTransaction(async tx => {
    const staff = await requirePermission(tx, staffToken, "couponCampaign");
    const productIds = [...new Set(settings.prizes.filter(prize => prize.type === "product").map(prize => prize.productId!))];
    const productDocs = productIds.length ? await tx.getAll(...productIds.map(id => db.collection("products").doc(id))) : [];
    const names = new Map(productDocs.map(doc => [doc.id, doc.get("name") as string]));
    if (productDocs.some(doc => !doc.exists)) throw new HttpError(400, "景品の商品が見つかりません。商品を選び直してください。");
    const prizes = settings.prizes.map(({ id, name, probability, type, value, productId }) => ({ id, name, probability, type, value: type === "product" ? 0 : value, ...(type === "product" ? { productId: productId!, productName: names.get(productId!)! } : {}) }));
    tx.set(ref(), { ...settings, prizes, updatedAt: Date.now(), updatedBy: uid });
    audit(tx, "coupon.lottery-settings", { uid, ...staff, target: { type: "settings", id: "lottery" }, details: { enabled: settings.enabled, prizes: settings.prizes.length } });
    return { ok: true };
  });
}
/** 乱数は注文リクエストのトランザクション外で作る。リトライでも引き直さない。 */
export async function prepareLottery(tx: Transaction, roll: number) {
  const { db } = firebaseAdmin();
  const raw = (await tx.get(ref())).data();
  const stored = lotterySettingsSchema.safeParse(raw ? { enabled: raw.enabled, validDays: raw.validDays, prizes: raw.prizes } : EMPTY_LOTTERY);
  return prepareFromStored(tx, db, roll, stored);
}
function prepareFromStored(tx: Transaction, db: ReturnType<typeof firebaseAdmin>["db"], roll: number, parsed: ReturnType<typeof lotterySettingsSchema.safeParse>) {
  const settings = parsed.success ? parsed.data : EMPTY_LOTTERY;
  const prize = drawPrize(settings, roll);
  return { issue(order: { id: string; uid: string; callNumber: string }) {
    if (!prize) return null;
    const now = Date.now(), code = couponCode(randomBytes(12));
    const validUntil = businessDate(new Date(now + (settings.validDays - 1) * 86_400_000));
    const label = prize.type === "product" ? `${prize.productName || prize.name}1点無料` : prize.type === "amount" ? `¥${prize.value.toLocaleString("ja-JP")}引き` : `${prize.value}%引き`;
    tx.create(db.collection("coupons").doc(code), { type: prize.type, value: prize.type === "product" ? 0 : prize.value, ...(prize.productId ? { productId: prize.productId, productName: prize.productName || prize.name } : {}), note: prize.name, minSubtotal: 0, maxDiscount: 0, validUntil, immediate: true, status: "active", issuedAt: now, issuedBy: order.uid, issuedStaffName: "注文時の抽選", issuedOrderId: order.id, issuedCallNumber: order.callNumber, usedAt: null, orderId: null, expireAt: couponExpireAt({ validUntil }) });
    const printJobId = enqueue(tx, { kind: "coupons", data: { label, note: prize.name, validUntil, immediate: true, codes: [code] } }, order.id);
    audit(tx, "coupon.lottery-win", { uid: order.uid, target: { type: "coupon", id: code, label }, details: { order: order.callNumber, prize: prize.id } });
    return { code, label, printJobId };
  } };
}
export const lotteryRoll = () => randomInt(10000);
