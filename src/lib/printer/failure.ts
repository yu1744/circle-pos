/**
 * 印刷に失敗した印刷物を、受付・会計の画面で知らせるための言葉にする（どの注文の何が出なかったか）。
 * 結果は printerStatus.lastFailure に残し、受付・会計が右上に出す。
 */
export type PrintFailure = { label: string; orderId: string | null; code: string; at: number };
const KIND: Record<string, string> = { ticket: "番号札", receipt: "領収書", sale: "レシート", report: "レポート", coupons: "クーポン券", test: "テスト印刷", staffBadge: "担当者カード" };
/** 印刷予約（kind・data・orderId）から「A-17 の番号札」などを作る。 */
export function failureLabel(job: { kind?: string; data?: Record<string, unknown>; orderId?: string | null }) {
  const kind = KIND[job.kind ?? "ticket"] ?? "印刷物";
  const data = job.data ?? {};
  const call = typeof data.callNumber === "string" ? data.callNumber : typeof data.reference === "string" ? String(data.reference).split("／")[0] : "";
  if (job.kind === "report" && typeof data.title === "string") return data.title;
  return call ? `${call} の${kind}` : kind;
}
/** プリンタが返した理由を、画面で読める言葉にする（分からないものは記号のまま）。 */
export function failureReason(code: string) {
  const known: Record<string, string> = {
    "no-response": "プリンタから応答がありません", EPTR_REC_EMPTY: "用紙がありません", EPTR_COVER_OPEN: "カバーが開いています",
    EX_TIMEOUT: "プリンタが時間内に応えませんでした", EPTR_AUTOMATICAL: "プリンタが自動で止まりました", EPTR_UNRECOVERABLE: "プリンタが復帰できないエラーです",
  };
  return known[code] ?? (code ? `エラー（${code}）` : "原因が分かりません");
}
