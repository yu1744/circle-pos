import "server-only";
import { timingSafeEqual } from "node:crypto";
import type { Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { estimateWaitMinutes, type WaitSample } from "@/lib/wait/domain";
import { PRINT_MAX_ATTEMPTS, PRINT_RETRY_MS, printRequestXml, ticketXml, type TicketData } from "./epson";

/**
 * 番号札の印刷（Epson Server Direct Print）。
 * printJobs     … 印刷予約（queued → sent → done／failed）。サーバーのみ。
 * printerStatus … プリンタが最後に問い合わせてきた時刻と印刷待ちの件数。受付・会計の画面に出す。
 * EPSON_SDP_SECRET を設定したときだけ有効になる（プリンタからの問い合わせの合言葉にも使う）。
 */
export const printingEnabled = () => Boolean(process.env.EPSON_SDP_SECRET);

/** プリンタからの問い合わせの合言葉を確かめる。URLの key か、Basic認証のパスワードで受け取る。 */
export function printerAuthorized(request: Request) {
  const secret = process.env.EPSON_SDP_SECRET;
  if (!secret) return false;
  const url = new URL(request.url);
  const basic = request.headers.get("authorization")?.match(/^Basic (.+)$/)?.[1];
  const candidates = [url.searchParams.get("key") ?? "", basic ? Buffer.from(basic, "base64").toString("utf8").split(":").slice(1).join(":") : ""];
  return candidates.some(value => value.length === secret.length && timingSafeEqual(Buffer.from(value), Buffer.from(secret)));
}

/** 注文の確定と同じトランザクションで呼ぶ。待ち時間の目安を出すための読み取りがあるので、書き込みより前に呼ぶ。 */
export async function prepareTicket(tx: Transaction) {
  if (!printingEnabled()) return null;
  const { db } = firebaseAdmin();
  const [stats, queued] = await Promise.all([tx.get(db.collection("waitStats").doc("current")), tx.get(db.collection("calls").where("status", "==", "queued"))]);
  const waitMinutes = estimateWaitMinutes((stats.get("samples") ?? []) as WaitSample[], queued.size + 1, Date.now());
  return (ticket: Omit<TicketData, "waitMinutes" | "storeName">, orderId: string) => enqueue(tx, { ...ticket, waitMinutes, storeName: process.env.NEXT_PUBLIC_STORE_NAME ?? "" }, orderId);
}
export function enqueue(tx: Transaction, ticket: TicketData, orderId: string, reprint = false) {
  const { db } = firebaseAdmin();
  tx.create(db.collection("printJobs").doc(), { status: "queued", kind: "ticket", orderId, ticket, reprint, attempts: 0, createdAt: Date.now(), sentAt: null, finishedAt: null, code: "" });
}

/** GetRequest：古い予約から1件送る。結果が返らないまま時間がたった送信済みのものは送り直す。 */
export async function nextPrint(printerId: string) {
  const { db } = firebaseAdmin();
  const jobs = db.collection("printJobs");
  return db.runTransaction(async tx => {
    // 複合インデックスを増やさないよう、状態ごとに取り出して並べ替える。
    const [queued, sent] = await Promise.all([tx.get(jobs.where("status", "==", "queued").limit(50)), tx.get(jobs.where("status", "==", "sent").limit(50))]);
    const now = Date.now();
    const stale = sent.docs.filter(doc => now - (doc.get("sentAt") ?? 0) > PRINT_RETRY_MS);
    const candidates = [...queued.docs, ...stale].sort((a, b) => a.get("createdAt") - b.get("createdAt"));
    let picked: (typeof candidates)[number] | null = null;
    for (const doc of candidates) {
      if ((doc.get("attempts") ?? 0) >= PRINT_MAX_ATTEMPTS) { tx.update(doc.ref, { status: "failed", finishedAt: now, code: "no-response" }); continue; }
      picked = doc; break;
    }
    if (picked) tx.update(picked.ref, { status: "sent", sentAt: now, attempts: (picked.get("attempts") ?? 0) + 1, printerId });
    tx.set(db.collection("printerStatus").doc(printerId || "default"), { lastSeenAt: now, waiting: queued.size + stale.length, updatedAt: now }, { merge: true });
    return picked ? printRequestXml(picked.id, ticketXml(picked.get("ticket") as TicketData)) : "";
  });
}

/** SetResponse：印刷結果を記録する。失敗（用紙切れなど）は failed にして、受付・会計から再印刷できるようにする。 */
export async function recordPrints(printerId: string, results: { jobId: string; success: boolean; code: string }[]) {
  const { db } = firebaseAdmin();
  const now = Date.now();
  await Promise.all(results.map(r => db.collection("printJobs").doc(r.jobId).update({ status: r.success ? "done" : "failed", finishedAt: now, code: r.code }).catch(() => undefined)));
  const failed = results.filter(r => !r.success);
  await db.collection("printerStatus").doc(printerId || "default").set({ lastSeenAt: now, ...(failed.length ? { lastError: failed[0].code || "unknown", lastErrorAt: now } : {}), updatedAt: now }, { merge: true });
}
