import "server-only";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { requireStaff } from "@/lib/staff/service";
import { requireOpenSession } from "@/lib/register/service";
import { audit } from "@/lib/audit/service";
import { staffTokenSchema } from "@/lib/staff/domain";

/** 手動で確かめたときに残すメモ（Square アプリの取引の番号・カードの下4桁など。任意）。 */
export const squareManualSchema = z.object({ staffToken: staffTokenSchema, note: z.string().trim().max(80).default("") }).strict();

/**
 * システムの不具合で Square 連携が使えず、スタッフが Square アプリで直接決済したときに、手動で会計済みにする。
 * Square に問い合わせて確かめられないので、担当者を記録し、操作ログに「手動」として残す。精算の Square の照合（アプリの売上との差）で、
 * 記録の間違いに気づけるようにする。決済結果の確認待ち（Square を開いたあと）と未会計（Square を開けなかった）のどちらからでもできる。
 */
export async function completeSquareManually(id: string, uid: string, input: unknown) {
  const { staffToken, note } = squareManualSchema.parse(input);
  const { db } = firebaseAdmin();
  const ref = db.collection("orders").doc(id);
  return db.runTransaction(async tx => {
    const order = await tx.get(ref);
    if (!order.exists) throw new HttpError(404, "注文が見つかりません。");
    const status = order.get("paymentStatus");
    if (status === "paid" && order.get("paymentMethod") === "square") return { ok: true, orderId: id, status: "paid" };
    if (order.get("fulfillmentStatus") !== "pending" || (status !== "processing" && status !== "unpaid")) throw new HttpError(409, "会計できる状態の注文ではありません。最新の状態を確認してください。");
    const attemptId = status === "processing" ? order.get("activeAttemptId") as string | null : null;
    const attemptRef = attemptId ? ref.collection("paymentAttempts").doc(attemptId) : null;
    const attempt = attemptRef ? await tx.get(attemptRef) : null;
    // 売上は、Square を開いたときの営業（なければ今の営業）に入れる。
    const sessionId = (attempt?.get("sessionId") as string | undefined) ?? (await requireOpenSession(tx)).id;
    const staff = await requireStaff(tx, staffToken);
    const amount = order.get("totalAmount") as number, now = Date.now();
    if (attemptRef) tx.update(attemptRef, { status: "succeeded", resolvedAt: now, resolvedBy: uid, resolution: "staff_confirmed_manual", resolvedStaffName: staff.staffName });
    tx.update(ref, { paymentStatus: "paid", paymentMethod: "square", paidAt: now, paidBy: uid, paidSessionId: sessionId, paidStaffId: staff.staffId, paidStaffName: staff.staffName, activeAttemptId: null, squareManual: true, ...(note ? { squareManualNote: note } : {}) });
    tx.update(db.collection("registerSessions").doc(sessionId), { squareSales: FieldValue.increment(amount), salesCount: FieldValue.increment(1) });
    audit(tx, "payment.square-manual", { uid, ...staff, target: { type: "order", id, label: order.get("callNumber") }, details: { amount, from: status, note } });
    return { ok: true, orderId: id, status: "paid" };
  });
}
