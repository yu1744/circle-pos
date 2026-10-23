import "server-only";
import { FieldValue, type Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { requireStaff } from "@/lib/staff/service";
import { requirePermission } from "@/lib/permissions/service";
import { audit } from "@/lib/audit/service";
import { enqueue, printerAvailable } from "@/lib/printer/service";
import { checkRows, checkSchema, summarizeSession, closeBlockMessage, closeBlockers, closeReceiptRows, closeSchema, countCash, squareCheck, emptySession, expectedCash, movementSchema, openSchema, settle } from "./domain";
import type { Order, RegisterSession, RegisterState } from "@/types/order";

const refs = () => {
  const { db } = firebaseAdmin();
  return { db, state: db.collection("registerState").doc("current"), session: (id: string) => db.collection("registerSessions").doc(id) };
};
/** 会計・注文の前に呼ぶ。トランザクション内の読み取りなので、書き込みより前に呼ぶこと。 */
export async function requireOpenSession(tx: Transaction, message = "レジ開け前、または精算後のため操作できません。レジ点検・精算画面でレジ開けしてください。") {
  const { state, session } = refs();
  const sessionId = (await tx.get(state)).get("sessionId") as string | null | undefined;
  if (!sessionId) throw new HttpError(409, message);
  return session(sessionId);
}
/** 同じ requestId の再送は、最初の結果を返して二重に記録しない。 */
async function current(tx: Transaction, requestId: string) {
  const { state, session } = refs();
  const stateDoc = await tx.get(state);
  const data = (stateDoc.data() ?? { sessionId: null, lastCarryOver: 0 }) as RegisterState;
  if (!data.sessionId) return { data, sessionRef: null, session: null, replay: false };
  const sessionRef = session(data.sessionId);
  const [sessionDoc, eventDoc] = await tx.getAll(sessionRef, sessionRef.collection("events").doc(requestId));
  return { data, sessionRef, session: sessionDoc.data() as Omit<RegisterSession, "id">, replay: eventDoc.exists };
}

export async function openRegister(uid: string, input: unknown) {
  const { requestId, staffToken, denominations } = openSchema.parse(input);
  const openingFloat = countCash(denominations);
  const { db, state, session } = refs();
  const ref = session(requestId);
  return db.runTransaction(async tx => {
    const [stateDoc, existing] = await tx.getAll(state, ref);
    if (existing.exists) return { ok: true, sessionId: requestId };
    if (stateDoc.get("sessionId")) throw new HttpError(409, "すでにレジ開け済みです。");
    // 前の営業の受け渡し前の注文が残っていると、A-01 から振り直す呼出番号が重なる。
    const pending = await tx.get(db.collection("orders").where("fulfillmentStatus", "==", "pending"));
    const blockers = closeBlockers(pending.docs.map(doc => doc.data() as Order));
    if (blockers.total) throw new HttpError(409, closeBlockMessage(blockers, "レジ開け"));
    const staff = await requireStaff(tx, staffToken);
    const now = Date.now();
    tx.create(ref, { status: "open", openedAt: now, openedBy: uid, openedStaffName: staff.staffName, openingFloat, openingDenominations: denominations, ...emptySession });
    tx.create(ref.collection("events").doc(requestId), { type: "open", amount: openingFloat, denominations, createdAt: now, createdBy: uid, ...staff });
    audit(tx, "register.open", { uid, ...staff, target: { type: "register", id: requestId }, details: { openingFloat } });
    tx.set(state, { sessionId: requestId, openedAt: now, lastCarryOver: stateDoc.get("lastCarryOver") ?? 0, updatedAt: now });
    return { ok: true, sessionId: requestId };
  });
}

export async function recordMovement(uid: string, input: unknown) {
  const { requestId, staffToken, type, amount, reason } = movementSchema.parse(input);
  const { db } = refs();
  return db.runTransaction(async tx => {
    const { sessionRef, replay } = await current(tx, requestId);
    if (replay) return { ok: true };
    if (!sessionRef) throw new HttpError(409, "レジ開け後に入出金できます。");
    const staff = await requirePermission(tx, staffToken, "registerMovement");
    tx.update(sessionRef, { [type === "pay-in" ? "payIn" : "payOut"]: FieldValue.increment(amount) });
    tx.create(sessionRef.collection("events").doc(requestId), { type, amount, reason, createdAt: Date.now(), createdBy: uid, ...staff });
    audit(tx, type === "pay-in" ? "register.pay-in" : "register.pay-out", { uid, ...staff, target: { type: "register", id: sessionRef.id }, details: { amount, reason } });
    return { ok: true };
  });
}

export async function checkRegister(uid: string, input: unknown) {
  const { requestId, staffToken, denominations } = checkSchema.parse(input);
  const { db } = refs();
  return db.runTransaction(async tx => {
    const { sessionRef, session, replay } = await current(tx, requestId);
    if (!sessionRef || !session) throw new HttpError(409, "レジ開け後に点検できます。");
    const eventRef = sessionRef.collection("events").doc(requestId);
    if (replay) return (await tx.get(eventRef)).data();
    const staff = await requireStaff(tx, staffToken);
    const print = await printerAvailable(tx);
    const counted = countCash(denominations), expected = expectedCash(session);
    const event = { type: "check", amount: counted, denominations, expected, difference: counted - expected, createdAt: Date.now(), createdBy: uid, ...staff };
    tx.create(eventRef, event);
    // 点検のレシート。プリンタが使えないときは画面から端末の印刷で出す。
    if (print) enqueue(tx, { kind: "report", data: { title: "点検レポート", rows: checkRows(session, event), printedAt: event.createdAt } });
    audit(tx, "register.check", { uid, ...staff, target: { type: "register", id: sessionRef.id }, details: { counted, expected, difference: counted - expected } });
    return { ...event, printed: print };
  });
}

export async function closeRegister(uid: string, input: unknown) {
  const { requestId, staffToken, denominations, carryOver, squareReported } = closeSchema.parse(input);
  const { db, state, session: sessionRefOf } = refs();
  return db.runTransaction(async tx => {
    const { data, sessionRef, session } = await current(tx, requestId);
    // 精算済みの再送は、締めた営業の結果をそのまま返す。
    if (!sessionRef && data.lastCloseRequestId === requestId && data.lastSessionId) return { id: data.lastSessionId, ...(await tx.get(sessionRefOf(data.lastSessionId))).data() };
    if (!sessionRef || !session) throw new HttpError(409, "レジ開けしていません。");
    // 受け渡し前の注文（未会計・Square の結果待ち・会計済みで未手渡し）が残っていたら締めない。
    const pending = await tx.get(db.collection("orders").where("fulfillmentStatus", "==", "pending"));
    const blockers = closeBlockers(pending.docs.map(doc => doc.data() as Order));
    if (blockers.total) throw new HttpError(409, closeBlockMessage(blockers));
    const staff = await requirePermission(tx, staffToken, "registerClose");
    const print = await printerAvailable(tx);
    // 売上の内訳（精算レポートの売上の項目）。この営業で会計した注文と、この営業で取り消した注文から作る。
    const [paid, refunded] = await Promise.all([
      tx.get(db.collection("orders").where("paidSessionId", "==", sessionRef.id)),
      tx.get(db.collection("orders").where("refundSessionId", "==", sessionRef.id)),
    ]);
    const summary = summarizeSession(paid.docs.map(doc => ({ ...doc.data(), id: doc.id }) as Order), refunded.docs.map(doc => ({ ...doc.data(), id: doc.id }) as Order), session.openedAt);
    // 精算番号は通し番号（戻らない）。精算の抜けがないかを、番号の連続で確かめられるようにする。
    const closeNumber = (data.closeCount ?? 0) + 1;
    let result;
    let square;
    try { result = settle(session, denominations, carryOver); square = squareCheck(session, squareReported); } catch (e) { throw new HttpError(400, (e as Error).message); }
    const now = Date.now();
    tx.update(sessionRef, { status: "closed", closedAt: now, closedBy: uid, closedStaffName: staff.staffName, denominations, ...result, ...square, closeNumber, summary });
    tx.create(sessionRef.collection("events").doc(requestId), { type: "close", amount: result.counted, denominations, expected: result.expected, difference: result.difference, ...square, createdAt: now, createdBy: uid, ...staff });
    audit(tx, "register.close", { uid, ...staff, target: { type: "register", id: sessionRef.id }, details: { closeNumber, netSales: summary.net, counted: result.counted, expected: result.expected, difference: result.difference, carryOver: result.carryOver, deposit: result.deposit, squareSales: session.squareSales, ...square } });
    tx.set(state, { ...data, sessionId: null, openedAt: null, lastCarryOver: carryOver, lastSessionId: sessionRef.id, lastCloseRequestId: requestId, closeCount: closeNumber, updatedAt: now });
    const closed = { id: sessionRef.id, ...session, status: "closed" as const, closedAt: now, closedBy: uid, closedStaffName: staff.staffName, denominations, ...result, ...square, closeNumber, summary };
    // 精算のレシート。プリンタが使えないときは、精算後に開くレポートから端末の印刷で出す。
    if (print) enqueue(tx, { kind: "report", data: { title: "精算レポート", rows: closeReceiptRows(closed), printedAt: now } });
    return { ...closed, printed: print };
  });
}
