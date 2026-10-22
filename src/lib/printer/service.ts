import "server-only";
import { timingSafeEqual } from "node:crypto";
import type { Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { estimateWaitMinutes, type WaitSample } from "@/lib/wait/domain";
import { readDeviceSettings } from "@/lib/devices/service";
import { ticketQr } from "@/lib/devices/domain";
import { HttpError } from "@/lib/http";
import { RECEIPT_LOGOS } from "./logo";
import { PAYMENT_BRANDS } from "./payments";
import { PRINTER_STALE_MS, PRINT_MAX_ATTEMPTS, PRINT_RETRY_MS, createThrottle, jobFromStored, jobXml, storedJobData, logoKeyOf, paperColumns, printRequestXml, type PrintJob, type StoreInfo, type TicketData } from "./epson";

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
  return candidates.some(value => value.length === secret.length && timingSafeEqual(Buffer.from(value), Buffer.from(secret)));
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
      enqueue(tx, { kind: "ticket", data: { ...ticket, waitMinutes, storeName: storeName(), qr: ticketQr(orderId, process.env.APP_ORIGIN, ticket.callNumber) } }, orderId),
  };
}
export const storeName = () => process.env.NEXT_PUBLIC_STORE_NAME ?? "";
/**
 * お客様に渡す紙の末尾に入れる店舗の情報。環境変数で変えられる（STORE_ADDRESS は「 / 」で改行）。
 * 指定がなければ、運営元（想空Labs / SoLaLabs）の住所と URL を使う。電話は指定したときだけ。
 */
export function storeInfo(): StoreInfo {
  const address = process.env.STORE_ADDRESS ?? "〒150-0043 東京都渋谷区道玄坂1丁目10番8号 / 渋谷道玄坂東急ビル2F−C";
  return { name: storeName(), address: address.split(" / ").map(line => line.trim()).filter(Boolean), url: process.env.STORE_URL ?? "https://solalabs.jp", tel: process.env.STORE_TEL || undefined };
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
    let picked: (typeof candidates)[number] | null = null;
    for (const doc of candidates) {
      if ((doc.get("attempts") ?? 0) >= PRINT_MAX_ATTEMPTS) { tx.update(doc.ref, { status: "failed", finishedAt: now, code: "no-response" }); continue; }
      picked = doc; break;
    }
    if (picked) tx.update(picked.ref, { status: "sent", sentAt: now, attempts: (picked.get("attempts") ?? 0) + 1, printerId });
    const waiting = queued.size + stale.length;
    if (picked || waiting !== lastWaiting.get(key) || statusThrottle(key, now)) {
      tx.set(db.collection("printerStatus").doc(key), { lastSeenAt: now, waiting, updatedAt: now }, { merge: true });
      lastWaiting.set(key, waiting);
    }
    // 以前の番号札の予約は、内容を ticket に入れていた。
    return picked ? printRequestXml(picked.id, jobXml(jobFromStored(picked.get("kind") ?? "ticket", picked.get("data") ?? picked.get("ticket")), { logo: logoKeyOf(process.env.EPSON_LOGO_KEY), image: RECEIPT_LOGOS.shop, poweredBy: { logo: RECEIPT_LOGOS.poweredBy, url: "solalabs.jp" }, store: storeInfo(), columns: paperColumns(process.env.EPSON_PAPER_MM), payments: Object.values(PAYMENT_BRANDS) })) : "";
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
