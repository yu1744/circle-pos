import "server-only";
import { redeemGift } from "@/lib/lottery/gift-service";
import { randomBytes } from "node:crypto";
import type { Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { requireStaff } from "@/lib/staff/service";
import { requirePermission } from "@/lib/permissions/service";
import { audit } from "@/lib/audit/service";
import { enqueue, printerAvailable } from "@/lib/printer/service";
import { orderAmounts, subtotalOf } from "@/lib/orders/tax";
import { couponCode, couponDiscount, couponPrintCondition, couponExpireAt, couponIssueSchema, couponLabel, couponState, type Coupon } from "./domain";
import type { Order, OrderItem } from "@/types/order";

const coupons = () => firebaseAdmin().db.collection("coupons");
/** クーポンの対象外の商品が1つでもあるか（券に「一部対象外」と添えるため。トランザクションの読み取りなので書き込みより前に呼ぶ）。 */
async function hasExcludedProducts(tx: Transaction) {
  return !(await tx.get(firebaseAdmin().db.collection("products").where("couponExcluded", "==", true).limit(1))).empty;
}

/** クーポンを発行する（既定は責任者のみ。権限タブで切り替えられる）。同じトランザクションで券の印刷を予約する（プリンタが使えないときは発行しない）。 */
export async function issueCoupons(uid: string, input: unknown) {
  const { staffToken, type, value, count, validUntil, note, minSubtotal, maxDiscount } = couponIssueSchema.parse(input);
  const { db } = firebaseAdmin();
  return db.runTransaction(async tx => {
    const staff = await requirePermission(tx, staffToken, "couponIssue");
    // 券を印刷できないまま発行すると、誰の手にも渡らない使えるクーポンが残るので、プリンタが使えるときだけ発行する。
    if (!await printerAvailable(tx)) throw new HttpError(409, "レシートプリンタが使えないため、クーポンを発行できません。機器設定でプリンタがオンで「接続中」になっているか確かめてください。");
    const excluded = await hasExcludedProducts(tx);
    const now = Date.now();
    // 12文字・31種類（約 5×10^17 通り）なので重なることはまずないが、重なったら create が失敗して発行全体をやり直せる。
    const codes = Array.from({ length: count }, () => couponCode(randomBytes(12)));
    for (const code of codes) tx.create(coupons().doc(code), { type, value, note, validUntil, minSubtotal, maxDiscount, status: "active", issuedAt: now, issuedBy: uid, issuedStaffName: staff.staffName, usedAt: null, orderId: null, callNumber: null, expireAt: couponExpireAt({ validUntil }) });
    const label = couponLabel({ type, value, maxDiscount });
    enqueue(tx, { kind: "coupons", data: { label, note, validUntil, condition: couponPrintCondition({ minSubtotal }, excluded), codes } });
    audit(tx, "coupon.issue", { uid, ...staff, target: { type: "coupon", id: codes[0], label }, details: { sheets: count, discount: label, validUntil, note, minSubtotal, maxDiscount } });
    return { codes, printed: true };
  });
}

/** 未使用のクーポンの券を印刷し直す（紙詰まり・用紙切れのあとなど）。担当者を記録し、操作ログに残す。 */
export async function reprintCoupon(uid: string, input: { code: string; staffToken: string }) {
  const { db } = firebaseAdmin();
  return db.runTransaction(async tx => {
    const doc = await tx.get(coupons().doc(input.code));
    if (!doc.exists) throw new HttpError(404, "クーポンが見つかりません。");
    const coupon = { ...doc.data(), id: doc.id } as Coupon;
    if (couponState(coupon, Date.now()) !== "active") throw new HttpError(409, "印刷し直せるのは未使用で有効期限内のクーポンだけです。");
    const staff = await requireStaff(tx, input.staffToken);
    if (!await printerAvailable(tx)) throw new HttpError(409, "レシートプリンタが使えないため、印刷できません。");
    const excluded = await hasExcludedProducts(tx);
    const label = couponLabel(coupon);
    enqueue(tx, { kind: "coupons", data: { label, note: coupon.note, validUntil: coupon.validUntil, condition: coupon.type === "product" ? "指定商品を1点無料で追加できます。券だけの0円会計もできます。" : couponPrintCondition(coupon, excluded), nextVisit: !!coupon.issuedOrderId && !coupon.immediate, immediate: !!coupon.immediate, codes: [coupon.id] } });
    audit(tx, "coupon.reprint", { uid, ...staff, target: { type: "coupon", id: coupon.id, label }, details: { coupon: coupon.id } });
    return { ok: true };
  });
}

/** 発行したクーポンの一覧（新しい順・最大300件）。 */
export async function listCoupons() {
  const snapshot = await coupons().orderBy("issuedAt", "desc").limit(300).get();
  return { coupons: snapshot.docs.map(doc => { const { expireAt: _, issuedBy: __, ...data } = doc.data(); return { ...data, id: doc.id } as Coupon; }) };
}

/**
 * 注文にクーポンを使う。番号札で選んだ未会計の注文だけに使え、ほかの割引とは重ねない。
 * クーポンの確認と使用済みにする書き込みを同じトランザクションで行うので、同じ券を2台で同時に読んでも1回しか使えない。
 */
export async function applyCoupon(orderId: string, uid: string, input: { code: string; staffToken: string }) {
  if ((await coupons().doc(input.code).get()).get("type") === "product") return redeemGift(uid, { ...input, orderId });
  const { db } = firebaseAdmin();
  const orderRef = db.collection("orders").doc(orderId), couponRef = coupons().doc(input.code);
  return db.runTransaction(async tx => {
    const [orderDoc, couponDoc] = await tx.getAll(orderRef, couponRef);
    if (!orderDoc.exists) throw new HttpError(404, "注文が見つかりません。");
    if (!couponDoc.exists) throw new HttpError(404, "このクーポンは発行されていないか、保管期間が過ぎて削除されています。");
    const order = orderDoc.data() as Order, coupon = { ...couponDoc.data(), id: couponDoc.id } as Coupon;
    const state = couponState(coupon, Date.now());
    if (state === "used") throw new HttpError(409, coupon.orderId === orderId ? "このクーポンはこの注文に使用済みです。" : `このクーポンは使用済みです（${coupon.callNumber ?? "別の注文"}）。`);
    if (state === "expired") throw new HttpError(409, `このクーポンは有効期限（${coupon.validUntil}）が過ぎています。`);
    if (order.fulfillmentStatus !== "pending" || order.paymentStatus !== "unpaid") throw new HttpError(409, "クーポンは未会計の注文だけに使えます。");
    // 購入時の発券は「次に来てもらう」ための券なので、発券した注文そのものの割引には使わせない。
    if (coupon.issuedOrderId === orderId && !coupon.immediate) throw new HttpError(409, "このクーポンはこの注文で発券したものです。次回以降のお買い上げで使えます。");
    if ((order.discountAmount ?? 0) > 0) throw new HttpError(409, "この注文にはすでに割引があります。クーポンはほかの割引と重ねて使えません。");
    const staff = await requireStaff(tx, input.staffToken);
    // クーポンの対象外の商品（メニュー管理で指定）は割り引かない。今の商品の設定で判断する（削除した商品は対象にする）。
    const productIds = [...new Set(order.items.map(i => i.productId))];
    const products = productIds.length ? await tx.getAll(...productIds.map(id => db.collection("products").doc(id))) : [];
    const excluded = new Set(products.filter(p => p.exists && p.get("couponExcluded") === true).map(p => p.id));
    const subtotal = order.subtotal ?? subtotalOf(order.items);
    if (coupon.minSubtotal && subtotal < coupon.minSubtotal) throw new HttpError(409, `このクーポンは ¥${coupon.minSubtotal.toLocaleString("ja-JP")}以上のお買い上げで使えます（この注文は ¥${subtotal.toLocaleString("ja-JP")}）。`);
    const items: OrderItem[] = order.items.map(({ discountExcluded: _, ...item }) => excluded.has(item.productId) ? { ...item, discountExcluded: true } : item);
    const eligible = subtotalOf(items.filter(i => !excluded.has(i.productId)));
    if (eligible === 0) throw new HttpError(409, "この注文には、クーポンの対象の商品がありません（すべてクーポン対象外の商品です）。");
    const amount = couponDiscount(eligible, coupon);
    if (amount >= subtotal && !coupon.immediate) throw new HttpError(400, "割引後の金額が0円になるため、このクーポンは使えません。");
    const now = Date.now(), label = couponLabel(coupon);
    // 外税の注文は、割引後の税抜の額に消費税を足し直して合計にする。
    const total = orderAmounts(items, amount, order.taxMode).total;
    tx.update(orderRef, { items, subtotal, discountAmount: amount, discountReason: `クーポン ${label}`, discountStaffName: staff.staffName, discountedAt: now, discountedBy: uid, totalAmount: total, couponCode: coupon.id });
    tx.update(couponRef, { status: "used", usedAt: now, orderId, callNumber: order.callNumber, usedStaffName: staff.staffName, expireAt: couponExpireAt(coupon, now) });
    audit(tx, "coupon.apply", { uid, ...staff, target: { type: "order", id: orderId, label: order.callNumber }, details: { coupon: coupon.id, discount: amount, subtotal, eligible, total } });
    return { ok: true, label, discount: amount, totalAmount: total, excluded: items.filter(i => i.discountExcluded).map(i => i.name) };
  });
}

/**
 * 注文に使ったクーポンを未使用に戻す。未会計の注文をキャンセルしたときと、割引を変えた・外したときに呼ぶ
 * （お客様の手元の券が無駄にならないように）。トランザクションの読み取りを先に済ませるため、読む関数と書く関数に分ける。
 */
export async function readCoupon(tx: Transaction, code: string | null | undefined) {
  return code ? tx.get(coupons().doc(code)) : null;
}
export function releaseCoupon(tx: Transaction, coupon: Awaited<ReturnType<typeof readCoupon>>, orderId: string) {
  if (!coupon?.exists || coupon.get("orderId") !== orderId) return;
  tx.update(coupon.ref, { status: "active", usedAt: null, orderId: null, callNumber: null, usedStaffName: null, expireAt: couponExpireAt({ validUntil: coupon.get("validUntil") }) });
}
