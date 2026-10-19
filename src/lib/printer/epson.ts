/**
 * Epson Server Direct Print（プリンタがサーバーに定期的に問い合わせて印刷する方式）のやり取り。
 * プリンタは GetRequest で印刷するものを取りに来て、印刷後に SetResponse で結果を送ってくる。
 * ここはサーバー・テストの両方から使う純粋な関数だけを置く。
 */
export type TicketData = { callNumber: string; createdAt: number; items: { name: string; quantity: number }[]; waitMinutes: number | null; storeName: string };

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const NEWLINE = "&#10;";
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
  lines.push('<feed line="3"/>');
  lines.push('<cut type="feed"/>');
  return `<epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print">${lines.join("")}</epos-print>`;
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
