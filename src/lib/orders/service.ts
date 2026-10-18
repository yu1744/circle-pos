import "server-only";
import { createHash } from "node:crypto";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { assertAction, businessDate, callNumber, cartSchema, priceCart } from "./domain";
import type { Order, Product } from "@/types/order";

export async function createOrder(uid: string, input: unknown) {
  const cart = cartSchema.parse(input);
  const { db } = firebaseAdmin();
  const id = createHash("sha256").update(`${uid}:${cart.requestId}`).digest("hex");
  const ref = db.collection("orders").doc(id);
  const date = businessDate(new Date());
  const counter = db.collection("dailyCounters").doc(date);
  return db.runTransaction(async tx => {
    const existing = await tx.get(ref);
    if (existing.exists) return { id, callNumber: existing.get("callNumber") };
    const counterDoc = await tx.get(counter);
    const productDocs = await tx.getAll(...cart.items.map(i => db.collection("products").doc(i.productId)));
    let items;
    try { items = priceCart(cart.items, productDocs.map(d => ({ ...d.data(), id: d.id }) as Product)); }
    catch (e) { throw new HttpError(409, (e as Error).message); }
    const sequence = (counterDoc.get("lastNumber") ?? 0) + 1;
    const order: Omit<Order, "id"> = {
      callNumber: callNumber(sequence), businessDate: date, items,
      totalAmount: items.reduce((sum, item) => sum + item.price * item.quantity, 0),
      kitchenStatus: "queued", paymentStatus: "unpaid", paymentMethod: null,
      fulfillmentStatus: "pending", createdAt: Date.now(), readyAt: null,
      paidAt: null, completedAt: null, activeAttemptId: null,
    };
    tx.set(counter, { lastNumber: sequence });
    tx.create(ref, { ...order, createdBy: uid });
    // 呼出表示の「調理中」側。monitorはordersを読めないので、番号と状態だけをここに写す。
    tx.set(db.collection("calls").doc(id), { callNumber: order.callNumber, status: "queued", queuedAt: order.createdAt, readyAt: null });
    return { id, callNumber: order.callNumber };
  });
}

export async function transition(id: string, action: "ready" | "undo-ready" | "cancel" | "cash-payment" | "complete", uid: string, details: { reason?: string; readyAt?: number } = {}) {
  const { db } = firebaseAdmin();
  const ref = db.collection("orders").doc(id);
  return db.runTransaction(async tx => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new HttpError(404, "注文が見つかりません。");
    const order = doc.data() as Order;
    // Replayed requests are harmless, including network retries after a successful write.
    if (action === "cancel" && order.fulfillmentStatus === "cancelled") return { ok: true };
    if (action === "ready" && order.kitchenStatus === "ready" ||
        action === "complete" && order.fulfillmentStatus === "completed" ||
        action === "cash-payment" && order.paymentStatus === "paid" && order.paymentMethod === "cash") return { ok: true };
    try { assertAction(order, action); } catch (e) { throw new HttpError(409, (e as Error).message); }
    const now = Date.now();
    if (action === "cancel") {
      if (!details.reason?.trim()) throw new HttpError(400, "キャンセル理由を入力してください。");
      tx.update(ref, { fulfillmentStatus: "cancelled", cancelledAt: now, cancelledBy: uid, cancelReason: details.reason.trim() });
      tx.delete(db.collection("calls").doc(id));
    } else if (action === "undo-ready") {
      if (order.kitchenStatus === "queued") return { ok: true };
      if (details.readyAt !== order.readyAt) throw new HttpError(409, "調理状態が変更されています。最新の注文を確認してください。");
      tx.update(ref, { kitchenStatus: "queued", readyAt: null, readyUndoneAt: now, readyUndoneBy: uid });
      // 消さずに「調理中」へ戻す。set なので、この変更より前に作られた注文の呼出データも補われる。
      tx.set(db.collection("calls").doc(id), { callNumber: order.callNumber, status: "queued", queuedAt: order.createdAt, readyAt: null });
    } else if (action === "ready") {
      tx.update(ref, { kitchenStatus: "ready", readyAt: now, readyBy: uid });
      tx.set(db.collection("calls").doc(id), { callNumber: order.callNumber, status: "ready", queuedAt: order.createdAt, readyAt: now });
    } else if (action === "cash-payment") {
      tx.update(ref, { paymentStatus: "paid", paymentMethod: "cash", paidAt: now, paidBy: uid });
    } else {
      tx.update(ref, { fulfillmentStatus: "completed", completedAt: now, completedBy: uid });
      tx.delete(db.collection("calls").doc(id));
    }
    return { ok: true };
  });
}
