import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { assertAction } from "@/lib/orders/domain";
import { requireOpenSession } from "@/lib/register/service";
import { requireStaff } from "@/lib/staff/service";
import { audit } from "@/lib/audit/service";
import { FieldValue } from "firebase-admin/firestore";
import { callbackSchema, squareUrl, validatePayments, type SquarePayment } from "./protocol";
import type { Order } from "@/types/order";

function config() {
  const applicationId = process.env.SQUARE_APPLICATION_ID;
  const locationId = process.env.SQUARE_LOCATION_ID;
  const token = process.env.SQUARE_ACCESS_TOKEN;
  const origin = process.env.APP_ORIGIN;
  if (!applicationId || !locationId || !token || !origin || new URL(origin).protocol !== "https:") throw new HttpError(503, "Squareの認証情報とHTTPSのAPP_ORIGINを設定してください。");
  return { applicationId, locationId, token, callbackUrl: new URL("/cashier/callback", origin).href };
}
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
type Attempt = { status: string; stateTokenHash: string; amount: number; createdAt: number; transactionId?: string; createdBy: string; sessionId?: string; staffId?: string; staffName?: string };

export async function startSquare(id: string, platform: "ios" | "android", uid: string, staffToken: string) {
  const cfg = config();
  const { db } = firebaseAdmin();
  const ref = db.collection("orders").doc(id);
  const attemptId = randomUUID();
  const token = randomBytes(32).toString("hex");
  const state = `${id}.${attemptId}.${token}`;
  const order = await db.runTransaction(async tx => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new HttpError(404, "注文が見つかりません。");
    const order = doc.data() as Order;
    try { assertAction(order, "square"); } catch (e) { throw new HttpError(409, (e as Error).message); }
    // 決済が確定したときにこの営業の売上へ入れる。結果待ちが残る間は精算できない。
    const session = await requireOpenSession(tx);
    const staff = await requireStaff(tx, staffToken);
    tx.create(ref.collection("paymentAttempts").doc(attemptId), { status: "pending", stateTokenHash: hash(token), amount: order.totalAmount, createdAt: Date.now(), createdBy: uid, resolvedAt: null, sessionId: session.id, ...staff });
    tx.update(ref, { paymentStatus: "processing", paymentMethod: "square", activeAttemptId: attemptId });
    audit(tx, "payment.square-start", { uid, ...staff, target: { type: "order", id, label: order.callNumber }, details: { amount: order.totalAmount } });
    return order;
  });
  return { url: squareUrl(platform, { ...cfg, amount: order.totalAmount, state, note: `KRC:${id}:${attemptId}` }), orderId: id };
}

async function squareGet<T>(path: string): Promise<T> {
  const response = await fetch(`https://connect.squareup.com/v2/${path}`, {
    headers: { Authorization: `Bearer ${config().token}`, "Square-Version": process.env.SQUARE_API_VERSION || "2026-01-22" },
    cache: "no-store", signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new HttpError(502, "Squareで決済結果を確認できません。時間を置いて再確認してください。");
  return response.json() as Promise<T>;
}

async function verifyAndComplete(id: string, attemptId: string, transactionId: string, uid: string) {
  const { db } = firebaseAdmin();
  const ref = db.collection("orders").doc(id);
  const attemptRef = ref.collection("paymentAttempts").doc(attemptId);
  const attempt = (await attemptRef.get()).data() as Attempt | undefined;
  if (!attempt) throw new HttpError(404, "決済履歴がありません。");
  const result = await squareGet<{ order?: { location_id: string; state: string; tenders?: { payment_id?: string; id: string }[] } }>(`orders/${encodeURIComponent(transactionId)}`);
  if (!result.order || result.order.location_id !== config().locationId || result.order.state !== "COMPLETED" || !result.order.tenders?.length || result.order.tenders.length > 20) throw new HttpError(409, "Squareの会計が未完了、または店舗が一致しません。");
  const payments = await Promise.all(result.order.tenders.map(async t => {
    const result = await squareGet<{ payment: SquarePayment }>(`payments/${encodeURIComponent(t.payment_id || t.id)}`);
    return result.payment;
  }));
  try { validatePayments(payments, { amount: attempt.amount, locationId: config().locationId, transactionId, createdAt: attempt.createdAt }); }
  catch (e) { throw new HttpError(409, (e as Error).message); }
  const receiptRef = db.collection("squareReceipts").doc(hash(transactionId));
  await db.runTransaction(async tx => {
    const [orderDoc, attemptDoc, receipt] = await tx.getAll(ref, attemptRef, receiptRef);
    if (attemptDoc.get("status") === "succeeded" && attemptDoc.get("transactionId") === transactionId) return;
    if (orderDoc.get("activeAttemptId") !== attemptId || orderDoc.get("paymentStatus") !== "processing" || attemptDoc.get("status") !== "pending") throw new HttpError(409, "注文の決済状態が変わりました。");
    if (receipt.exists) throw new HttpError(409, "このSquare取引はすでに別の会計に使用されています。");
    tx.create(receiptRef, { orderId: id, attemptId, transactionId, createdAt: Date.now() });
    tx.update(attemptRef, { status: "succeeded", transactionId, resolvedAt: Date.now() });
    tx.update(ref, { paymentStatus: "paid", paymentMethod: "square", paidAt: Date.now(), paidBy: uid, ...(attempt.sessionId && { paidSessionId: attempt.sessionId }), ...(attempt.staffId && { paidStaffId: attempt.staffId, paidStaffName: attempt.staffName }) });
    if (attempt.sessionId) tx.update(db.collection("registerSessions").doc(attempt.sessionId), { squareSales: FieldValue.increment(attempt.amount), salesCount: FieldValue.increment(1) });
    audit(tx, "payment.square-complete", { uid, staffId: attempt.staffId, staffName: attempt.staffName, target: { type: "order", id, label: orderDoc.get("callNumber") }, details: { amount: attempt.amount, transactionId } });
  });
  return { ok: true, orderId: id, status: "paid" };
}

export async function squareCallback(input: unknown, uid: string) {
  const data = callbackSchema.parse(input);
  const match = /^([a-zA-Z0-9_-]{1,128})\.([a-f0-9-]{36})\.([a-f0-9]{64})$/.exec(data.state);
  if (!match) throw new HttpError(400, "決済照合情報が不正です。");
  const [, id, attemptId, token] = match;
  const { db } = firebaseAdmin();
  const ref = db.collection("orders").doc(id);
  const attemptRef = ref.collection("paymentAttempts").doc(attemptId);
  await db.runTransaction(async tx => {
    const [order, doc] = await tx.getAll(ref, attemptRef);
    if (!doc.exists || doc.get("stateTokenHash") !== hash(token)) throw new HttpError(403, "決済照合情報が一致しません。");
    if (doc.get("status") === "succeeded") return;
    if (order.get("activeAttemptId") !== attemptId || doc.get("status") !== "pending") throw new HttpError(409, "この決済要求は終了しています。");
    if (data.transactionId) {
      if (doc.get("transactionId") && doc.get("transactionId") !== data.transactionId) throw new HttpError(409, "取引IDが一致しません。");
      tx.update(attemptRef, { transactionId: data.transactionId });
    } else if (data.errorCode) {
      // App-switch responses aren't signed. Never unlock a possibly charged order based on a URL alone.
      tx.update(attemptRef, { reportedError: data.errorCode });
    }
  });
  if (data.transactionId) return verifyAndComplete(id, attemptId, data.transactionId, uid);
  return { ok: false, orderId: id, status: "processing", message: "決済結果は未確定です。Squareの取引履歴を確認し、受付画面で照合してください。" };
}

export async function reconcileSquare(id: string, uid: string, input: { transactionId?: string; confirmNoCharge?: boolean; staffToken?: string }) {
  const { db } = firebaseAdmin();
  const ref = db.collection("orders").doc(id);
  const order = await ref.get();
  const attemptId = order.get("activeAttemptId");
  if (!attemptId || order.get("paymentStatus") !== "processing") throw new HttpError(409, "確認待ちの決済がありません。");
  const attemptRef = ref.collection("paymentAttempts").doc(attemptId);
  const attempt = await attemptRef.get();
  const transactionId = input.transactionId || attempt.get("transactionId");
  if (transactionId) return verifyAndComplete(id, attemptId, transactionId, uid);
  if (!input.confirmNoCharge) throw new HttpError(409, "Squareの取引IDを入力してください。オフライン決済はオンライン反映までお待ちください。");
  await db.runTransaction(async tx => {
    const [current, currentAttempt] = await tx.getAll(ref, attemptRef);
    if (current.get("paymentStatus") !== "processing" || current.get("activeAttemptId") !== attemptId || currentAttempt.get("transactionId")) throw new HttpError(409, "決済状態が変わりました。再確認してください。");
    // 請求がないことを確かめた担当者を記録する（お金にかかわる訂正なので、担当者なしでは戻せない）。
    const staff = await requireStaff(tx, input.staffToken);
    tx.update(attemptRef, { status: "canceled", resolvedAt: Date.now(), resolvedBy: uid, resolution: "staff_confirmed_no_charge", resolvedStaffName: staff.staffName });
    tx.update(ref, { paymentStatus: "unpaid", paymentMethod: null, activeAttemptId: null });
    audit(tx, "payment.square-no-charge", { uid, ...staff, target: { type: "order", id, label: current.get("callNumber") }, details: { amount: current.get("totalAmount") } });
  });
  return { ok: true, orderId: id, status: "unpaid" };
}
