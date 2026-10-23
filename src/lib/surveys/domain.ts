import { z } from "zod";
/** お客様の所属学科（アンケートで1つ選ぶ）。 */
export const DEPARTMENTS = { it: "IT学科", design: "デザイン学科", game: "ゲーム学科", architecture: "建築学科" } as const;
export type Department = keyof typeof DEPARTMENTS;
/** 満足度の理由（いくつでも・任意）。other を選んだときは reasonOther に内容を書いてもらう。 */
export const REASONS = { system: "システム（注文・会計のしやすさ）", products: "販売商品", design: "デザイン", other: "その他" } as const;
export type Reason = keyof typeof REASONS;
export const surveySchema = z.object({
  requestId: z.uuid(), ticket: z.string().min(1).max(300).optional(),
  department: z.enum(Object.keys(DEPARTMENTS) as [Department, ...Department[]]),
  rating: z.number().int().min(1).max(5),
  // 理由は後から足した項目なので、送られてこなければ選ばなかったことにする。
  reasons: z.array(z.enum(Object.keys(REASONS) as [Reason, ...Reason[]])).max(4).refine(list => new Set(list).size === list.length).default([]),
  reasonOther: z.string().trim().max(200).default(""),
  returnVisit: z.enum(["yes", "maybe", "no"]),
  comment: z.string().trim().max(1000),
}).strict().refine(value => value.reasons.includes("other") ? !!value.reasonOther : !value.reasonOther, { message: "「その他」を選んだときは内容を入力してください。", path: ["reasonOther"] });
/** department は学科の質問を足す前の回答にはない。 */
export type SurveyResponse = { id: string; department?: Department; rating: number; reasons?: Reason[]; reasonOther?: string; returnVisit: "yes" | "maybe" | "no"; comment: string; createdAt: number; callNumber?: string };
export const VISIT_LABELS = { yes: "利用したい", maybe: "わからない", no: "利用しない" } as const;
export function surveyUrl(origin: string | undefined) {
  if (!origin) return "";
  try { const url = new URL(origin); return ["https:", "http:"].includes(url.protocol) ? `${url.origin}/survey` : ""; } catch { return ""; }
}
