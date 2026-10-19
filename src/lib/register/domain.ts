import { z } from "zod";
import { staffTokenSchema } from "@/lib/staff/domain";
import type { RegisterSession } from "@/types/order";

/** 日本円の金種。点検・精算ではこの順に枚数を入力する。 */
export const DENOMINATIONS = [10000, 5000, 2000, 1000, 500, 100, 50, 10, 5, 1] as const;
/** 1金種あたりの枚数の上限。打ち間違い（桁の多い入力）をそのまま通さないため、現実的な枚数に抑える。 */
export const MAX_PIECES = 999;
const amount = z.number().int().min(0).max(10_000_000);
export const denominationsSchema = z.object(Object.fromEntries(DENOMINATIONS.map(d => [String(d), z.number().int().min(0).max(MAX_PIECES)]))) as z.ZodType<Record<string, number>>;
const requestId = z.uuid();
export const openSchema = z.object({ requestId, staffToken: staffTokenSchema, denominations: denominationsSchema });
export const movementSchema = z.object({ requestId, staffToken: staffTokenSchema, type: z.enum(["pay-in", "pay-out"]), amount: amount.min(1), reason: z.string().trim().min(1).max(200) });
export const checkSchema = z.object({ requestId, staffToken: staffTokenSchema, denominations: denominationsSchema });
export const closeSchema = z.object({ requestId, staffToken: staffTokenSchema, denominations: denominationsSchema, carryOver: amount });

export function countCash(denominations: Record<string, number>) {
  return DENOMINATIONS.reduce((sum, d) => sum + d * (denominations[String(d)] ?? 0), 0);
}
/** ドロアに理論上あるはずの現金。釣銭準備金＋現金売上＋入金−出金−現金返金。 */
export function expectedCash(session: Pick<RegisterSession, "openingFloat" | "cashSales" | "cashRefunds" | "payIn" | "payOut">) {
  return session.openingFloat + session.cashSales - session.cashRefunds + session.payIn - session.payOut;
}
export function settle(session: Pick<RegisterSession, "openingFloat" | "cashSales" | "cashRefunds" | "payIn" | "payOut">, denominations: Record<string, number>, carryOver: number) {
  const counted = countCash(denominations);
  if (carryOver > counted) throw new Error("繰越準備金は実際の現金残高以下にしてください。");
  const expected = expectedCash(session);
  return { counted, expected, difference: counted - expected, carryOver, deposit: counted - carryOver };
}
export const emptySession = { cashSales: 0, cashRefunds: 0, payIn: 0, payOut: 0, squareSales: 0, salesCount: 0, refundCount: 0 };
