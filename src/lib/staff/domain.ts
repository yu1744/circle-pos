import { z } from "zod";

export const staffIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
/** 担当者の切り替えに使うID。覚えやすい数字で良い。 */
export const staffCodeSchema = z.string().regex(/^\d{1,8}$/, "IDは数字1〜8桁で入力してください。");
/** パス。数字4〜8桁。 */
export const staffPinSchema = z.string().regex(/^\d{4,8}$/, "パスは数字4〜8桁で入力してください。");
/** 切り替え後に端末へ渡すトークン。お金を扱う操作ではこれを送り、サーバーが担当者を確かめる。 */
export const staffTokenSchema = z.string().regex(/^[a-f0-9]{64}$/);
/** pin は新規登録では必須、編集では空なら変更しない。 */
export const staffInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  code: staffCodeSchema,
  pin: z.union([z.literal(""), staffPinSchema]),
  /** パスを変えるときは、今のパスを入れてもらう。 */
  currentPin: z.union([z.literal(""), staffPinSchema]).optional(),
  active: z.boolean(),
  /** 責任者。会計の取消・入出金・精算・担当者管理は責任者だけができる。 */
  manager: z.boolean(),
  sortOrder: z.number().int().min(0).max(100_000),
}).strict();
export const staffSignInSchema = z.object({ code: staffCodeSchema, pin: staffPinSchema }).strict();
/** 切り替えの有効期間。過ぎたら担当者はもう一度IDとパスを入れる。 */
export const STAFF_SESSION_MS = 12 * 60 * 60_000;
/** パスをこの回数続けて間違えると、そのIDをしばらく使えなくする。4桁の数字は総当たりで破られやすいため。 */
export const STAFF_MAX_FAILURES = 5;
export const STAFF_LOCK_MS = 5 * 60_000;
