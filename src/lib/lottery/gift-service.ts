import "server-only";
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { requireStaff } from "@/lib/staff/service";
import { staffTokenSchema } from "@/lib/staff/domain";
import { requireOpenSession } from "@/lib/register/service";
import { readStoreSettings } from "@/lib/store/service";
import { prepareTicket } from "@/lib/printer/service";
import { audit } from "@/lib/audit/service";
import { couponExpireAt, couponLabel, couponState, type Coupon } from "@/lib/coupons/domain";
import { businessDate, callNumber, initialKitchenState } from "@/lib/orders/domain";
import { soldOut } from "@/lib/products/domain";
import type { Order, OrderItem, Product } from "@/types/order";
const inputSchema = z.object({ code: z.string().regex(/^CPN-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/), staffToken: staffTokenSchema, orderId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).optional() }).strict();
/** 無料商品券は追加商品の在庫・調理も通常どおり扱う。券の消費と追加を同一トランザクションにする。 */
export async function redeemGift(uid: string, input: unknown) {
  const { code, staffToken, orderId } = inputSchema.parse(input), { db } = firebaseAdmin();
  return db.runTransaction(async tx => {
    const couponRef = db.collection("coupons").doc(code), couponDoc = await tx.get(couponRef);
    if (!couponDoc.exists) throw new HttpError(404, "無料商品券が見つかりません。");
    const coupon = { ...couponDoc.data(), id: code } as Coupon;
    if (coupon.type !== "product" || !coupon.immediate || !coupon.productId) throw new HttpError(409, "この券は無料商品券ではありません。割引券は番号札を選んでから読み込んでください。");
    const staff = await requireStaff(tx, staffToken);
    if (couponState(coupon, Date.now()) !== "active") throw new HttpError(409, "この無料商品券は使用済みか、有効期限が過ぎています。");
    const session = await requireOpenSession(tx);
    const id = orderId ?? createHash("sha256").update(`gift:${code}`).digest("hex"), ref = db.collection("orders").doc(id);
    const [doc, productDoc] = await tx.getAll(ref, db.collection("products").doc(coupon.productId));
    const order = doc.exists ? { ...doc.data(), id } as Order : null;
    if (orderId && (!order || order.paymentStatus !== "unpaid" || order.fulfillmentStatus !== "pending")) throw new HttpError(409, "無料商品を追加できるのは未会計・受け渡し前の注文だけです。");
    if (!orderId && order) throw new HttpError(409, "この券の0円会計はすでに作成されています。");
    if (order && (order.giftCouponCodes?.length ?? 0) >= 10) throw new HttpError(409, "1注文に追加できる無料商品券は10枚までです。");
    const relays = order ? await tx.get(db.collection("paymentRelays").where("orderId", "==", id).where("status", "==", "waiting").limit(1)) : null;
    if (relays && !relays.empty) throw new HttpError(409, "スマホへ送った決済待機を取り消してから追加してください。");
    const product = { ...productDoc.data(), id: productDoc.id } as Product;
    if (!productDoc.exists || product.isHidden || soldOut(product)) throw new HttpError(409, "無料券の対象商品が売り切れか販売停止です。スタッフに確認してください。");
    const store = order ? null : await readStoreSettings(tx);
    const print = !order ? await prepareTicket(tx) : null;
    const counter = db.collection("callCounters").doc(session.id), counterDoc = !order ? await tx.get(counter) : null;
    const now = Date.now(), number = order?.callNumber ?? callNumber((counterDoc?.get("lastNumber") ?? 0) + 1);
    const item: OrderItem = { productId: product.id, name: `${product.name}（無料商品券）`, price: 0, quantity: 1, taxRate: product.taxRate ?? 8, rewardCouponCode: code };
    if (typeof product.stock === "number") tx.update(productDoc.ref, { stock: product.stock - 1 });
    const kitchen = order ? (product.requiresCooking !== false ? { kitchenStatus: "queued" as const, readyAt: null } : { kitchenStatus: order.kitchenStatus, readyAt: order.readyAt }) : initialKitchenState([product], now);
    if (order) {
      tx.update(ref, { items: [...order.items, item], giftCouponCodes: [...(order.giftCouponCodes ?? []), code], ...kitchen });
    } else {
      const zero: Omit<Order, "id"> = { items: [item], callNumber: number, businessDate: businessDate(new Date(now)), totalAmount: 0, subtotal: 0, taxMode: store!.taxMode, ...kitchen, paymentStatus: "paid", paymentMethod: "cash", fulfillmentStatus: "pending", createdAt: now, paidAt: now, completedAt: null, activeAttemptId: null, sessionId: session.id, paidSessionId: session.id, paidStaffId: staff.staffId, paidStaffName: staff.staffName, giftCouponCodes: [code] };
      tx.create(ref, { ...zero, createdBy: uid, paidBy: uid, cashReceived: 0 });
      tx.set(counter, { lastNumber: (counterDoc?.get("lastNumber") ?? 0) + 1 });
      tx.update(session, { salesCount: FieldValue.increment(1) });
      print?.print?.({ callNumber: number, createdAt: now, ready: kitchen.kitchenStatus === "ready", items: [{ name: item.name, quantity: 1, price: 0 }], total: 0, reference: id.slice(0, 10) }, id);
    }
    tx.set(db.collection("calls").doc(id), { callNumber: number, status: kitchen.kitchenStatus, queuedAt: order?.createdAt ?? now, readyAt: kitchen.readyAt });
    tx.update(couponRef, { status: "used", usedAt: now, orderId: id, callNumber: number, usedStaffName: staff.staffName, expireAt: couponExpireAt(coupon, now) });
    audit(tx, "coupon.gift-redeem", { uid, ...staff, target: { type: "order", id, label: number }, details: { coupon: code, product: product.id, standalone: !order } });
    return { ok: true, orderId: id, callNumber: number, label: couponLabel(coupon), totalAmount: order?.totalAmount ?? 0, standalone: !order, printProblem: print?.problem ?? null };
  });
}
