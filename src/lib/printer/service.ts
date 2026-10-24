import "server-only";
import { timingSafeEqual } from "node:crypto";
import type { Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { estimateWaitMinutes, type WaitSample } from "@/lib/wait/domain";
import { readDeviceSettings } from "@/lib/devices/service";
import { ticketQr } from "@/lib/devices/domain";
import { HttpError } from "@/lib/http";
import { POWERED_BY } from "./powered-by";
import { paymentRows } from "./payment-layout";
import { PRINTER_STALE_MS, PRINT_MAX_ATTEMPTS, PRINT_RETRY_MS, createThrottle, jobFromStored, jobXml, storedJobData, logoKeyOf, paperColumns, printRequestXml, toStoreInfo, withStore, type PrintJob, type TicketData } from "./epson";
import { readStoreSettings } from "@/lib/store/service";
import { readStoreLogo } from "@/lib/store/logo";
import { failureLabel, type PrintFailure } from "./failure";
import { EMPTY_STORE } from "@/lib/store/domain";

/**
 * レシートプリンタへの印刷（Epson Server Direct Print）。番号札・領収書・精算レポート・テスト印刷を同じ予約の列で出す。
 * printJobs     … 印刷予約（queued → sent → done／failed）。サーバーのみ。
 * printerStatus … プリンタが最後に問い合わせてきた時刻と印刷待ちの件数。受付・会計の画面に出す。
 * EPSON_SDP_SECRET を設定し、機器設定でプリンタをオンにしているときだけ印刷予約を作る（合言葉はプリンタからの問い合わせにも使う）。
 */
export const printingEnabled = () => Boolean(process.env.EPSON_SDP_SECRET);

/** プリンタからの問い合わせの合言葉を確かめる。URLの key か、Basic認証のパスワードで受け取る。 */
export function printerAuthorized(request: Request) {
  const secret = process.env.EPSON_SDP_SECRET;
  if (!secret) return false;
  const url = new URL(request.url);
  const basic = request.headers.get("authorization")?.match(/^Basic (.+)$/)?.[1];
  const candidates = [url.searchParams.get("key") ?? "", basic ? Buffer.from(basic, "base64").toString("utf8").split(":").slice(1).join(":") : ""];
  return candidates.some(value => Buffer.byteLength(value) === Buffer.byteLength(secret) && timingSafeEqual(Buffer.from(value), Buffer.from(secret)));
}

/**
 * 番号札を印刷できない理由。機器設定でプリンタがオンなのに印刷できないとき、セルフ注文の画面でスタッフを呼んでもらう。
 * not-configured … サーバーに EPSON_SDP_SECRET がない／offline … プリンタからの問い合わせがない・途絶えている
 */
export type TicketProblem = "not-configured" | "offline";
/**
 * 注文の確定と同じトランザクションで呼ぶ。読み取りがあるので、書き込みより前に呼ぶ。
 * print は印刷予約を作る関数（印刷しないときは null）。プリンタがつながっていないときは予約を作らない
 * （つながったあとに出ると、スタッフが再印刷した分と合わせて2枚出てしまうため）。
 */
export async function prepareTicket(tx: Transaction) {
  const { db } = firebaseAdmin();
  const settings = await readDeviceSettings(tx);
  if (!settings.printer) return { print: null, problem: null };
  if (!printingEnabled()) return { print: null, problem: "not-configured" as TicketProblem };
  const [printers, stats, queued] = await Promise.all([tx.get(db.collection("printerStatus")), tx.get(db.collection("waitStats").doc("current")), tx.get(db.collection("calls").where("status", "==", "queued"))]);
  const now = Date.now();
  if (!printers.docs.some(p => now - (p.get("lastSeenAt") ?? 0) <= PRINTER_STALE_MS)) return { print: null, problem: "offline" as TicketProblem };
  const waitMinutes = estimateWaitMinutes((stats.get("samples") ?? []) as WaitSample[], queued.size + 1, now);
  return {
    problem: null,
    print: (ticket: Omit<TicketData, "waitMinutes" | "storeName" | "qr">, orderId: string) =>
      enqueue(tx, { kind: "ticket", data: { ...ticket, waitMinutes, qr: ticketQr(orderId, process.env.APP_ORIGIN, ticket.callNumber) } }, orderId),
  };
}
/**
 * いまレシートプリンタで印刷できるか（設定がある・機器設定でオン・プリンタが問い合わせてきている）。
 * 点検・精算のレシートは、印刷できるときだけ同じトランザクションで予約する（できないときは画面から端末の印刷で出す）。
 * トランザクションの読み取りなので、書き込みより前に呼ぶ。
 */
export async function printerAvailable(tx: Transaction) {
  if (!printingEnabled()) return false;
  const settings = await readDeviceSettings(tx);
  if (!settings.printer) return false;
  const printers = await tx.get(firebaseAdmin().db.collection("printerStatus"));
  const now = Date.now();
  return printers.docs.some(p => now - (p.get("lastSeenAt") ?? 0) <= PRINTER_STALE_MS);
}
/**
 * 番号札以外（再印刷・領収書・精算レポート・テスト印刷）の前に呼ぶ。印刷できない設定なら、理由を返して止める。
 * トランザクション内では書き込みより前に呼ぶ。
 */
export async function requirePrinter(tx?: Transaction) {
  if (!printingEnabled()) throw new HttpError(409, "レシートプリンタが設定されていません。");
  const settings = await readDeviceSettings(tx);
  if (!settings.printer) throw new HttpError(409, "機器設定でレシートプリンタがオフになっています。");
  return settings;
}
/** 印刷予約を作り、その ID を返す（セルフ注文の画面が印刷できたかを確かめるのに使う）。 */
export function enqueue(tx: Transaction, job: PrintJob, orderId: string | null = null, reprint = false) {
  const { db } = firebaseAdmin();
  const ref = db.collection("printJobs").doc();
  tx.create(ref, { status: "queued", kind: job.kind, orderId, data: storedJobData(job), reprint, attempts: 0, createdAt: Date.now(), sentAt: null, finishedAt: null, code: "" });
  return ref.id;
}
/** 印刷予約の結果。中身は返さない。 */
export async function printJobResult(jobId: string) {
  const doc = await firebaseAdmin().db.collection("printJobs").doc(jobId).get();
  if (!doc.exists) throw new HttpError(404, "印刷予約が見つかりません。");
  return { status: doc.get("status") as "queued" | "sent" | "done" | "failed", code: (doc.get("code") as string) ?? "" };
}
/** 注文にかかわらない印刷（精算レポート・テスト印刷）。 */
export async function printNow(job: PrintJob) {
  const { db } = firebaseAdmin();
  await db.runTransaction(async tx => { await requirePrinter(tx); enqueue(tx, job); });
  return { ok: true };
}

/** GetRequest：古い予約から1件送る。結果が返らないまま時間がたった送信済みのものは送り直す。 */
/** 同じプリンタの問い合わせは、この間隔に1回だけデータベースを見る（それより短い間隔の問い合わせには「印刷なし」を返す）。番号札が出るまでの遅れは最大この時間。 */
const POLL_INTERVAL_MS = 3_000;
/** 最終問い合わせ時刻の書き込みは、印刷待ちの枚数が変わらない限りこの間隔に1回（未接続の判定は1分なので足りる）。 */
const STATUS_WRITE_MS = 15_000;
const pollThrottle = createThrottle(POLL_INTERVAL_MS);
const statusThrottle = createThrottle(STATUS_WRITE_MS);
const lastWaiting = new Map<string, number>();
export async function nextPrint(printerId: string) {
  const { db } = firebaseAdmin();
  const jobs = db.collection("printJobs");
  const key = printerId || "default";
  if (!pollThrottle(key, Date.now())) return "";
  return db.runTransaction(async tx => {
    // 複合インデックスを増やさないよう、状態ごとに取り出して並べ替える。
    const [queued, sent] = await Promise.all([tx.get(jobs.where("status", "==", "queued").limit(50)), tx.get(jobs.where("status", "==", "sent").limit(50))]);
    const now = Date.now();
    const stale = sent.docs.filter(doc => now - (doc.get("sentAt") ?? 0) > PRINT_RETRY_MS);
    const candidates = [...queued.docs, ...stale].sort((a, b) => a.get("createdAt") - b.get("createdAt"));
    // 店舗の情報（店名・住所・登録番号）は、印刷する直前に今の設定を入れる。読み取りは書き込みより前に、印刷するものがあるときだけ。
    const [store, logo] = candidates.length ? await Promise.all([readStoreSettings(tx), readStoreLogo(tx)]) : [null, null];
    let picked: (typeof candidates)[number] | null = null;
    // 何度送っても応答がなく諦めた印刷物（受付・会計の画面で知らせる）。
    let failure: PrintFailure | null = null;
    for (const doc of candidates) {
      if ((doc.get("attempts") ?? 0) >= PRINT_MAX_ATTEMPTS) {
        tx.update(doc.ref, { status: "failed", finishedAt: now, code: "no-response" });
        failure ??= { label: failureLabel({ kind: doc.get("kind"), data: doc.get("data") ?? doc.get("ticket"), orderId: doc.get("orderId") }), orderId: doc.get("orderId") ?? null, code: "no-response", at: now };
        continue;
      }
      picked = doc; break;
    }
    if (picked) tx.update(picked.ref, { status: "sent", sentAt: now, attempts: (picked.get("attempts") ?? 0) + 1, printerId });
    const waiting = queued.size + stale.length;
    if (picked || failure || waiting !== lastWaiting.get(key) || statusThrottle(key, now)) {
      tx.set(db.collection("printerStatus").doc(key), { lastSeenAt: now, waiting, updatedAt: now, ...(failure ? { lastFailure: failure } : {}) }, { merge: true });
      lastWaiting.set(key, waiting);
    }
    // 以前の番号札の予約は、内容を ticket に入れていた。
    return picked ? printRequestXml(picked.id, jobXml(withStore(jobFromStored(picked.get("kind") ?? "ticket", picked.get("data") ?? picked.get("ticket")), store ?? EMPTY_STORE), { logo: logoKeyOf(process.env.EPSON_LOGO_KEY), image: logo, poweredBy: store?.poweredBy === false ? null : { ...POWERED_BY, message: store?.poweredByMessage ?? "" }, store: toStoreInfo(store ?? EMPTY_STORE), columns: paperColumns(process.env.EPSON_PAPER_MM), payments: paymentRows(store?.paymentMethods, paperColumns(process.env.EPSON_PAPER_MM) * 12) })) : "";
  });
}

/** SetResponse：印刷結果を記録する。失敗（用紙切れなど）は failed にして、受付・会計から再印刷できるようにする。 */
export async function recordPrints(printerId: string, results: { jobId: string; success: boolean; code: string }[]) {
  const { db } = firebaseAdmin();
  const now = Date.now();
  await Promise.all(results.map(r => db.collection("printJobs").doc(r.jobId).update({ status: r.success ? "done" : "failed", finishedAt: now, code: r.code }).catch(() => undefined)));
  const failed = results.filter(r => !r.success);
  // 何が出なかったか（「A-17 の番号札」など）を残し、受付・会計の画面で知らせる。
  const failure = failed.length ? await failureOf(failed[0].jobId, failed[0].code || "unknown", now) : null;
  await db.collection("printerStatus").doc(printerId || "default").set({ lastSeenAt: now, ...(failed.length ? { lastError: failed[0].code || "unknown", lastErrorAt: now, lastFailure: failure } : {}), updatedAt: now }, { merge: true });
}

/** 失敗した印刷予約から、知らせる内容を作る（予約が読めなければ種類だけ）。 */
async function failureOf(jobId: string, code: string, at: number): Promise<PrintFailure> {
  const doc = await firebaseAdmin().db.collection("printJobs").doc(jobId).get().catch(() => null);
  const job = doc?.exists ? { kind: doc.get("kind"), data: doc.get("data") ?? doc.get("ticket"), orderId: doc.get("orderId") } : {};
  return { label: failureLabel(job), orderId: (job as { orderId?: string }).orderId ?? null, code, at };
}
