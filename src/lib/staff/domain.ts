import { z } from "zod";

export const staffIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
/** 担当者の切り替えに使うID。覚えやすい数字で良い。 */
export const staffCodeSchema = z.string().regex(/^\d{1,8}$/, "IDは数字1〜8桁で入力してください。");
/** パス。数字4〜8桁。 */
export const staffPinSchema = z.string().regex(/^\d{4,8}$/, "パスは数字4〜8桁で入力してください。");
/** 切り替え後に端末へ渡すトークン。お金を扱う操作ではこれを送り、サーバーが担当者を確かめる。 */
export const staffTokenSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const staffInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  code: staffCodeSchema,
  /** 新規登録ではパス（必須）、編集では責任者による上書き（空なら変えない）。 */
  pin: z.union([z.literal(""), staffPinSchema]),
  active: z.boolean(),
  /** 責任者。会計の取消・入出金・精算・担当者管理は責任者だけができる。 */
  manager: z.boolean(),
  sortOrder: z.number().int().min(0).max(100_000),
}).strict();
/** newPin は、初回のパス変更が必要な担当者が切り替えるときに送る。 */
/** 本人によるパス変更。 */
export const staffPinChangeSchema = z.object({ staffToken: staffTokenSchema, currentPin: staffPinSchema, newPin: staffPinSchema }).strict();
export const staffSignInSchema = z.object({ code: staffCodeSchema, pin: staffPinSchema, newPin: staffPinSchema.optional() }).strict();
/** お客様に見える端末の「従業員」で、ID とパスだけを確かめる。 */
export const staffVerifySchema = z.object({ code: staffCodeSchema, pin: staffPinSchema }).strict();
/**
 * 責任者のパスとして弱すぎるもの（同じ数字の繰り返し・1ずつ増える／減る連番）。
 * 責任者は会計の取消や現金の出し入れができるため、最初に試される値は使わせない。
 */
export function weakPin(pin: string) {
  if (/^(\d)\1+$/.test(pin)) return true;
  const steps = [...pin].slice(1).map((d, i) => (Number(d) - Number(pin[i]) + 10) % 10);
  return steps.every(s => s === 1) || steps.every(s => s === 9);
}
/** 切り替えの有効期間。過ぎたら担当者はもう一度IDとパスを入れる。 */
export const STAFF_SESSION_MS = 12 * 60 * 60_000;
/** パスをこの回数続けて間違えると、そのIDをしばらく使えなくする。4桁の数字は総当たりで破られやすいため。 */
export const STAFF_MAX_FAILURES = 5;
export const STAFF_LOCK_MS = 5 * 60_000;

/**
 * 担当者カード（QR）。会計の QR リーダーで読むと、IDとパスを入れずにその担当者に切り替わる。
 * QR の中身は推測されにくい合言葉（KRCSTAFF-XXXX…）だけで、担当者のIDは入れない（サーバーは合言葉のハッシュから担当者を探す）。
 * QR リーダーは大文字・小文字を取り違えることがあるので、合言葉は英大文字と数字だけにする。再発行すると古いカードは使えなくなる。
 */
export const STAFF_BADGE_PREFIX = "KRCSTAFF-";
/** 読み間違えやすい文字（0/O・1/I/L）を除いた英大文字と数字（クーポンと同じ）。24文字で約119ビット。 */
export const STAFF_BADGE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const STAFF_BADGE_LENGTH = 24;
export function staffBadgeCode(bytes: Uint8Array) {
  return STAFF_BADGE_PREFIX + [...bytes.slice(0, STAFF_BADGE_LENGTH)].map(b => STAFF_BADGE_ALPHABET[b % STAFF_BADGE_ALPHABET.length]).join("");
}
/** QR リーダーで読んだ文字から担当者カードの合言葉を取り出す（大文字にそろえる）。担当者カードでなければ null。 */
export function staffBadgeFromQr(text: string) {
  const match = text.trim().toUpperCase().match(new RegExp(`^${STAFF_BADGE_PREFIX}([${STAFF_BADGE_ALPHABET}]{${STAFF_BADGE_LENGTH}})$`));
  return match ? STAFF_BADGE_PREFIX + match[1] : null;
}
export const staffBadgeSignInSchema = z.object({ badge: z.string().max(64).transform((value, ctx) => staffBadgeFromQr(value) ?? (ctx.addIssue({ code: "custom", message: "担当者カードを読み取れませんでした。" }), z.NEVER)) }).strict();
