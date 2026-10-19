import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/** パスはそのまま保存せず、担当者ごとのソルト付きでハッシュにする。 */
export function hashPin(pin: string) {
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: scryptSync(pin, salt, 32).toString("hex") };
}
export function verifyPin(pin: string, salt: string, hash: string) {
  const actual = scryptSync(pin, salt, 32), expected = Buffer.from(hash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
/** トークンそのものは保存せず、ハッシュをドキュメントIDにする。 */
export const newStaffToken = () => randomBytes(32).toString("hex");
export const hashStaffToken = (token: string) => createHash("sha256").update(token).digest("hex");
