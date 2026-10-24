import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { requireStaff } from "@/lib/staff/service";
import { audit } from "@/lib/audit/service";
import { readCoupon, releaseCoupon } from "@/lib/coupons/service";
import type { Order, Product } from "@/types/order";
import { orderEditSchema, planOrderEdit } from "./edit";
import { orderAmounts } from "./tax";

/**
 * 受付・会計で、未会計の注文の品目を変える（数量の増減・削除・追加）。
 * 金額が変わるので、Square の決済結果の確認中・スマホへ送った決済の待機中は変えない。割引とクーポンは外し、券は未使用に戻す。
 * 残数は増えた分を減らし、減った分を戻す。調理完了の注文に品目が増えたら、厨房が作れるよう調理待ちに戻す。担当者を記録し、操作ログに残す。
 */
export async function editOrder(id: string, uid: string, input: unknown) {
  const { staffToken, items: requested } = orderEditSchema.parse(input);
  const { db } = firebaseAdmin();
  const ref = db.collection("orders").doc(id);
  return db.runTransaction(async tx => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new HttpError(404, "注文が見つかりません。");
    const order = { ...doc.data(), id } as Order;
    if (order.fulfillmentStatus !== "pending" || order.paymentStatus !== "unpaid") throw new HttpError(409, "注文の編集は、未会計で受け渡し前の注文だけにできます。");
    const relays = await tx.get(db.collection("paymentRelays").where("orderId", "==", id).where("status", "==", "waiting").limit(1));
    if (!relays.empty) throw new HttpError(409, "スマホへ送った決済を待っています。決済待機を取り消してから編集してください。");
    const ids = [...new Set([...order.items.map(i => i.productId), ...requested.map(i => i.productId)])];
    const productDocs = await tx.getAll(...ids.map(productId => db.collection("products").doc(productId)));
    const coupon = await readCoupon(tx, order.couponCode);
    const staff = await requireStaff(tx, staffToken);
    let plan;
    try { plan = planOrderEdit(order.items.filter(item => !item.rewardCouponCode), requested, productDocs.filter(d => d.exists).map(d => ({ ...d.data(), id: d.id }) as Product)); }
    catch (e) { throw new HttpError(409, (e as Error).message); }
    if (!plan.changed) return { ok: true, totalAmount: order.totalAmount };
    // 無料商品券の品目は編集対象から外し、0円と券の使用状態を維持する。
    plan.items.push(...order.items.filter(item => item.rewardCouponCode));
    // 外税の注文は、品目を変えたあとの税抜の小計に消費税を足し直して合計にする（割引は外す）。
    const { subtotal, total } = orderAmounts(plan.items, 0, order.taxMode), now = Date.now();
    const backToKitchen = plan.increased && order.kitchenStatus === "ready";
    tx.update(ref, {
      items: plan.items, subtotal, totalAmount: total, discountAmount: 0, discountReason: "", couponCode: null,
      editedAt: now, editedBy: uid, editedStaffName: staff.staffName,
      ...(backToKitchen ? { kitchenStatus: "queued", readyAt: null } : {}),
    });
    for (const [productId, delta] of plan.stock) tx.update(db.collection("products").doc(productId), { stock: FieldValue.increment(delta) });
    if (backToKitchen) tx.set(db.collection("calls").doc(id), { callNumber: order.callNumber, status: "queued", queuedAt: order.createdAt, readyAt: null });
    releaseCoupon(tx, coupon, id);
    const summary = (list: { name: string; quantity: number }[]) => list.map(i => `${i.name}×${i.quantity}`).join("、");
    audit(tx, "order.edit", { uid, ...staff, target: { type: "order", id, label: order.callNumber }, details: { before: summary(order.items), after: summary(plan.items), total: `${order.totalAmount} → ${total}`, discountRemoved: (order.discountAmount ?? 0) > 0, backToKitchen } });
    return { ok: true, totalAmount: total, discountRemoved: (order.discountAmount ?? 0) > 0, backToKitchen };
  });
}
