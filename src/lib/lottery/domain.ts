import { z } from "zod";
import { staffTokenSchema } from "../staff/domain";
export const lotteryPrizeSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/), name: z.string().trim().min(1).max(40),
  probability: z.number().min(0.01).max(100).multipleOf(0.01),
  type: z.enum(["product", "amount", "percent"]), productId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).optional(),
  productName: z.string().trim().max(100).optional(),
  value: z.number().int().min(0).max(100_000),
}).strict().refine(p => p.type === "product" ? !!p.productId : p.value > 0 && (p.type !== "percent" || p.value <= 100), "景品の商品・割引内容を確認してください。");
export const lotterySettingsSchema = z.object({ enabled: z.boolean(), validDays: z.number().int().min(1).max(365), prizes: z.array(lotteryPrizeSchema).max(20) }).strict()
  .refine(s => s.prizes.reduce((sum, p) => sum + Math.round(p.probability * 100), 0) <= 10000, "当選確率の合計は100%以下にしてください。")
  .refine(s => new Set(s.prizes.map(p => p.id)).size === s.prizes.length, "景品のIDが重複しています。")
  .refine(s => !s.enabled || s.prizes.length > 0, "景品を1つ以上登録してください。");
export type LotterySettings = z.infer<typeof lotterySettingsSchema>;
export const EMPTY_LOTTERY: LotterySettings = { enabled: false, validDays: 1, prizes: [] };
export const lotterySaveSchema = lotterySettingsSchema.safeExtend({ staffToken: staffTokenSchema });
/** 0〜9999の暗号学的乱数を1回だけ使用。各確率の区間外は外れ（再抽選しない）。 */
export function drawPrize(settings: LotterySettings, roll: number) {
  if (!Number.isInteger(roll) || roll < 0 || roll >= 10000) throw new Error("抽選値が不正です。");
  if (!settings.enabled) return null;
  let end = 0;
  for (const prize of settings.prizes) { end += Math.round(prize.probability * 100); if (roll < end) return prize; }
  return null;
}
