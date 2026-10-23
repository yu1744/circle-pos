import { z } from "zod";
export const surveySchema = z.object({
  requestId: z.uuid(), ticket: z.string().min(1).max(300).optional(),
  rating: z.number().int().min(1).max(5), returnVisit: z.enum(["yes", "maybe", "no"]),
  comment: z.string().trim().max(1000),
}).strict();
export type SurveyResponse = { id: string; rating: number; returnVisit: "yes" | "maybe" | "no"; comment: string; createdAt: number; callNumber?: string };
export const VISIT_LABELS = { yes: "利用したい", maybe: "わからない", no: "利用しない" } as const;
export function surveyUrl(origin: string | undefined) {
  if (!origin) return "";
  try { const url = new URL(origin); return ["https:", "http:"].includes(url.protocol) ? `${url.origin}/survey` : ""; } catch { return ""; }
}
