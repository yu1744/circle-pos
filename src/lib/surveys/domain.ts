import { z } from "zod";
import { orderIdFromQr } from "../devices/domain";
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
  // 「また利用したいか」は学祭では聞かないので外した。外す前に開いた画面から送られてきても受け付け、保存はしない。
  returnVisit: z.enum(["yes", "maybe", "no"]).optional(),
  comment: z.string().trim().max(1000),
}).strict().refine(value => value.reasons.includes("other") ? !!value.reasonOther : !value.reasonOther, { message: "「その他」を選んだときは内容を入力してください。", path: ["reasonOther"] });
/** 実送信には番号札が必須。管理画面の見本では質問だけを試せる。 */
export const surveySubmissionSchema = surveySchema.safeExtend({ ticket: z.string().min(1).max(300).refine(value => !!orderIdFromQr(value), "番号札のQRからアンケートを開いてください。") });
/** department は学科の質問を足す前の回答にはない。 */
export type SurveyResponse = { id: string; department?: Department; rating: number; reasons?: Reason[]; reasonOther?: string; returnVisit?: "yes" | "maybe" | "no"; comment: string; createdAt: number; callNumber?: string };
/** 以前の回答（「また利用したいか」を聞いていたころ）を一覧に出すための言葉。 */
export const VISIT_LABELS = { yes: "利用したい", maybe: "わからない", no: "利用しない" } as const;

/** 満足度を3つに分ける（理由を「満足の理由」と「不満の理由」に分けて数えるため）。 */
export const RATING_GROUPS = { satisfied: "満足（4・5）", neutral: "ふつう（3）", dissatisfied: "不満（1・2）" } as const;
export type RatingGroup = keyof typeof RATING_GROUPS;
export const ratingGroup = (rating: number): RatingGroup => rating >= 4 ? "satisfied" : rating === 3 ? "neutral" : "dissatisfied";
type Counts = Record<RatingGroup, number>;
const zero = (): Counts => ({ satisfied: 0, neutral: 0, dissatisfied: 0 });
export type SurveySummary = {
  count: number; average: number | null;
  /** ratings[0] が満足度1の件数、ratings[4] が満足度5の件数。 */
  ratings: number[];
  /** 学科ごとの件数と平均満足度。学科を聞く前の回答は unknown にまとめる。 */
  departments: { key: Department | "unknown"; count: number; average: number | null }[];
  /** 理由ごとに、選んだ回答の数を満足度の分け方ごとに数える。 */
  reasons: { key: Reason; total: number; byGroup: Counts }[];
};
/** すべての回答の集計（回答の一覧は最新100件だけだが、集計は全件から出す）。 */
export function summarizeSurveys(rows: { department?: Department; rating: number; reasons?: Reason[] }[]): SurveySummary {
  const valid = rows.filter(row => Number.isInteger(row.rating) && row.rating >= 1 && row.rating <= 5);
  const average = (list: typeof valid) => list.length ? Math.round(list.reduce((sum, row) => sum + row.rating, 0) / list.length * 10) / 10 : null;
  const departmentOf = (row: (typeof valid)[number]) => row.department && row.department in DEPARTMENTS ? row.department : "unknown";
  const keys = [...Object.keys(DEPARTMENTS) as Department[], "unknown" as const];
  return {
    count: valid.length, average: average(valid),
    ratings: [1, 2, 3, 4, 5].map(value => valid.filter(row => row.rating === value).length),
    departments: keys.map(key => { const list = valid.filter(row => departmentOf(row) === key); return { key, count: list.length, average: average(list) }; })
      .filter(row => row.key !== "unknown" || row.count > 0),
    reasons: (Object.keys(REASONS) as Reason[]).map(key => {
      const byGroup = zero();
      for (const row of valid) if (row.reasons?.includes(key)) byGroup[ratingGroup(row.rating)]++;
      return { key, total: byGroup.satisfied + byGroup.neutral + byGroup.dissatisfied, byGroup };
    }),
  };
}
export function surveyUrl(origin: string | undefined) {
  if (!origin) return "";
  try { const url = new URL(origin); return ["https:", "http:"].includes(url.protocol) ? `${url.origin}/survey` : ""; } catch { return ""; }
}
