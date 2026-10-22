import { z } from "zod";
import { staffTokenSchema } from "@/lib/staff/domain";

/**
 * 金額を入力して出す領収書（注文に結び付かないもの。前払い・団体のまとめ払いなど）。
 * 税率ごとの税込金額を入れ、内消費税は注文の領収書と同じく税率ごとに1円未満を切り捨てる。
 * 領収書を出したことだけを記録し、売上には入れない（売上は会計で記録する）。
 */
export const MANUAL_RECEIPT_METHODS = { cash: "現金", card: "カード等（Square）", other: "その他", "": "" } as const;
export type ManualReceiptMethod = keyof typeof MANUAL_RECEIPT_METHODS;
const yenAmount = z.number().int().min(0).max(10_000_000);
export const manualReceiptSchema = z.object({
  staffToken: staffTokenSchema,
  to: z.string().trim().max(40).default(""),
  note: z.string().trim().max(40).default(""),
  amount10: yenAmount, amount8: yenAmount,
  method: z.enum(["cash", "card", "other", ""]).default(""),
  print: z.boolean().default(false),
  /** landscape は横向きの領収書（レシート紙に90度回して印字）。 */
  layout: z.enum(["roll", "landscape"]).default("roll"),
}).strict().refine(v => v.amount10 + v.amount8 > 0, { message: "金額を入力してください。" });
export type ManualReceiptInput = z.input<typeof manualReceiptSchema>;

/** 税率ごとの対象額と内消費税（金額のある税率だけ。10% → 8% の順）。 */
export function manualTaxes(amount10: number, amount8: number) {
  return ([[10, amount10], [8, amount8]] as const).filter(([, amount]) => amount > 0).map(([rate, amount]) => ({ rate, amount, tax: Math.floor(amount * rate / (100 + rate)) }));
}
/** 領収書の番号（M- と記録のIDの先頭8文字）。注文の領収書（呼出番号／注文番号）と区別する。 */
export const manualReceiptReference = (id: string) => `M-${id.slice(0, 8)}`;
