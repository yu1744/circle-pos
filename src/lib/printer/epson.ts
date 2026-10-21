/**
 * Epson Server Direct Print（プリンタがサーバーに定期的に問い合わせて印刷する方式）のやり取り。
 * プリンタは GetRequest で印刷するものを取りに来て、印刷後に SetResponse で結果を送ってくる。
 * ここはサーバー・テストの両方から使う純粋な関数だけを置く。
 */
export type TicketData = { callNumber: string; createdAt: number; items: { name: string; quantity: number }[]; waitMinutes: number | null; storeName: string; qr?: string };
/** 領収書。金額や税額はサーバーで計算した値をそのまま印字する。 */
export type ReceiptData = {
  storeName: string; registrationNumber: string; to: string; note: string; reissue: boolean;
  items: { name: string; quantity: number; amount: number; reduced: boolean }[];
  subtotal: number; discount: number; discountReason: string; total: number;
  taxes: { rate: number; amount: number; tax: number }[];
  paidAt: number; method: string; reference: string; staffName: string;
};
/** 精算レポート。画面のレポートと同じ「項目・値」の並びを印字する。 */
export type ReportData = { storeName: string; title: string; rows: [string, string][]; printedAt: number };
export type PrintJob = { kind: "ticket"; data: TicketData } | { kind: "receipt"; data: ReceiptData } | { kind: "report"; data: ReportData } | { kind: "test"; data: { storeName: string; requestedAt: number } };

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const NEWLINE = "&#10;";
const yen = (amount: number) => `${amount < 0 ? "−" : ""}¥${Math.abs(amount).toLocaleString("ja-JP")}`;
const jst = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(at);

/** 番号札の ePOS-Print XML。呼出番号を大きく、品目と注意書きを添えて、最後に用紙をカットする。 */
export function ticketXml(ticket: TicketData) {
  const lines: string[] = [];
  const text = (value: string, attrs = "") => lines.push(`<text lang="ja" smooth="true"${attrs}>${escape(value)}${NEWLINE}</text>`);
  lines.push('<text align="center"/>');
  if (ticket.storeName) text(ticket.storeName, ' dw="false" dh="false"');
  text("呼出番号", ' dw="true" dh="true"');
  lines.push(`<text width="5" height="5" em="true">${escape(ticket.callNumber)}${NEWLINE}</text>`);
  lines.push('<text width="1" height="1" em="false"/>');
  text(jst(ticket.createdAt));
  lines.push('<feed line="1"/>');
  lines.push('<text align="left"/>');
  for (const item of ticket.items) text(`${item.name}  ×${item.quantity}`);
  lines.push('<feed line="1"/>');
  lines.push('<text align="center"/>');
  if (ticket.waitMinutes !== null) text(`調理完了まで 約${ticket.waitMinutes}分（目安）`);
  text("番号が呼ばれたら受付へお越しください");
  text("お会計は商品のお受け取り時です", ' em="true"');
  lines.push('<text em="false"/>');
  // 受付の QR リーダーで読むと、その注文が選ばれる。
  if (ticket.qr) { lines.push('<feed line="1"/>'); lines.push(`<symbol type="qrcode_model_2" level="level_m" width="5">${escape(ticket.qr)}</symbol>`); }
  lines.push('<feed line="3"/>');
  lines.push('<cut type="feed"/>');
  return document(lines);
}

const document = (lines: string[]) => `<epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print">${lines.join("")}</epos-print>`;
/** 80mm 紙・フォントAの1行の幅（半角48文字）。半角（ASCII・¥・半角カナ）以外は、×なども含めて全角の2文字分として数える。 */
export const LINE_WIDTH = 48;
const widthOf = (value: string) => [...value].reduce((sum, c) => sum + (/[\u0020-\u007e\u00a5\uff61-\uff9f]/.test(c) ? 1 : 2), 0);
/** 左に項目、右に値。収まらないときは値を次の行の右端に送る。 */
export function columns(label: string, value: string, width = LINE_WIDTH) {
  const gap = width - widthOf(label) - widthOf(value);
  return gap >= 1 ? label + " ".repeat(gap) + value : label + "\n" + " ".repeat(Math.max(0, width - widthOf(value))) + value;
}
function writer() {
  const lines: string[] = [];
  const text = (value: string, attrs = "") => { for (const line of value.split("\n")) lines.push(`<text lang="ja" smooth="true"${attrs}>${escape(line)}${NEWLINE}</text>`); };
  const rule = () => text("-".repeat(LINE_WIDTH));
  return { lines, text, rule, align: (value: "left" | "center" | "right") => lines.push(`<text align="${value}"/>`) };
}

/** 領収書（適格簡易請求書の記載事項：発行者名・登録番号・取引日・品目・税率ごとの対象額と税額）。 */
export function receiptXml(r: ReceiptData) {
  const { lines, text, rule, align } = writer();
  align("center");
  text(r.reissue ? "領収書（再発行）" : "領収書", ' dw="true" dh="true"');
  lines.push('<text dw="false" dh="false"/>');
  lines.push('<feed line="1"/>');
  align("left");
  text(`${r.to} 様`, ' dw="true" dh="false"');
  lines.push('<text dw="false"/>');
  align("center");
  lines.push(`<text width="2" height="2" em="true">${escape(yen(r.total))}${NEWLINE}</text>`);
  lines.push('<text width="1" height="1" em="false"/>');
  text("（税込）");
  align("left");
  text(`但し ${r.note}`);
  text("上記正に領収いたしました");
  rule();
  for (const item of r.items) text(columns(`${item.name}${item.reduced ? " ※" : ""} ×${item.quantity}`, yen(item.amount)));
  rule();
  if (r.discount > 0) { text(columns("小計", yen(r.subtotal))); text(columns(`割引${r.discountReason ? `（${r.discountReason}）` : ""}`, yen(-r.discount))); }
  text(columns("合計", yen(r.total)), ' em="true"');
  lines.push('<text em="false"/>');
  for (const t of r.taxes) text(columns(`${t.rate}%対象${t.rate === 8 ? "（軽減）" : ""}`, `${yen(t.amount)}（内税 ${yen(t.tax)}）`));
  if (r.items.some(i => i.reduced)) text("※は軽減税率（8%）対象です。");
  rule();
  text(columns("日時", jst(r.paidAt)));
  if (r.method) text(columns("お支払い", r.method));
  text(columns("番号", r.reference));
  if (r.staffName) text(columns("担当", r.staffName));
  lines.push('<feed line="1"/>');
  text(r.storeName || "（店舗名未設定）", ' em="true"');
  lines.push('<text em="false"/>');
  text(`登録番号 ${r.registrationNumber || "（未設定）"}`);
  lines.push('<feed line="3"/>');
  lines.push('<cut type="feed"/>');
  return document(lines);
}

/** 精算レポート。項目と値を1行ずつ左右に並べる。 */
export function reportXml(r: ReportData) {
  const { lines, text, rule, align } = writer();
  align("center");
  if (r.storeName) text(r.storeName);
  text(r.title, ' dw="true" dh="true"');
  lines.push('<text dw="false" dh="false"/>');
  align("left");
  rule();
  for (const [label, value] of r.rows) text(columns(label, value));
  rule();
  text(columns("印刷日時", jst(r.printedAt)));
  lines.push('<feed line="3"/>');
  lines.push('<cut type="feed"/>');
  return document(lines);
}

/** テスト印刷。機器設定の画面から、つながっているかを確かめるのに使う。 */
export function testXml({ storeName, requestedAt }: { storeName: string; requestedAt: number }) {
  const { lines, text, align } = writer();
  align("center");
  text("テスト印刷", ' dw="true" dh="true"');
  lines.push('<text dw="false" dh="false"/>');
  if (storeName) text(storeName);
  text(jst(requestedAt));
  text("この紙が出ていれば、プリンタはつながっています。");
  lines.push('<feed line="3"/>');
  lines.push('<cut type="feed"/>');
  return document(lines);
}

export function jobXml(job: PrintJob) {
  if (job.kind === "receipt") return receiptXml(job.data);
  if (job.kind === "report") return reportXml(job.data);
  if (job.kind === "test") return testXml(job.data);
  return ticketXml(job.data);
}

/** GetRequest への応答。印刷ジョブの ID を printjobid に入れ、結果の照合に使う。 */
export function printRequestXml(jobId: string, eposPrint: string) {
  return `<?xml version="1.0" encoding="utf-8"?>
<PrintRequestInfo Version="2.00"><ePOSPrint><Parameter><devid>local_printer</devid><timeout>10000</timeout><printjobid>${escape(jobId)}</printjobid></Parameter><PrintData>${eposPrint}</PrintData></ePOSPrint></PrintRequestInfo>`;
}

/**
 * SetResponse の ResponseFile から、ジョブごとの印刷結果を取り出す。
 * printjobid は <Parameter> 側、成否は <response success="..."> 側にあるので、<ePOSPrint> のまとまりごとに両方を探す。
 */
export function parsePrintResponse(xml: string) {
  const blocks = xml.match(/<ePOSPrint\b[\s\S]*?<\/ePOSPrint>/g) ?? [xml];
  return blocks.flatMap(block => {
    const jobId = block.match(/<printjobid>([^<]*)<\/printjobid>/)?.[1]?.trim() ?? "";
    const response = block.match(/<response\b[^>]*>/)?.[0] ?? "";
    return jobId ? [{ jobId, success: /success="true"/.test(response), code: response.match(/code="([^"]*)"/)?.[1] ?? "" }] : [];
  });
}

/** 送ったのに結果が返らないジョブを、この時間で送り直す（電源断・通信断のあと）。 */
export const PRINT_RETRY_MS = 60_000;
/** プリンタからの問い合わせがこの時間途絶えたら、画面に警告を出す。 */
export const PRINTER_STALE_MS = 60_000;
/** 送り直しの上限。超えたら失敗として残す（無限に紙を出し続けないため）。 */
export const PRINT_MAX_ATTEMPTS = 3;
/** エラーをこの時間だけ画面に出し続ける（用紙を足したあとも残り続けないように）。 */
export const PRINTER_ERROR_SHOW_MS = 10 * 60_000;
/**
 * 画面に出すプリンタの状態。off は機器設定でオフ、none は一度も問い合わせてきていない（未設定・未接続）。
 * 複数台あるときは、いちばん悪い状態を返す。
 */
export function printerState(printers: { lastSeenAt: number; lastError?: string; lastErrorAt?: number }[], enabled: boolean, now: number): "off" | "none" | "stale" | "error" | "ok" {
  if (!enabled) return "off";
  if (!printers.length) return "none";
  if (printers.some(p => now - p.lastSeenAt > PRINTER_STALE_MS)) return "stale";
  if (printers.some(p => p.lastError && p.lastErrorAt && now - p.lastErrorAt < PRINTER_ERROR_SHOW_MS)) return "error";
  return "ok";
}
