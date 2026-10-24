import { z } from "zod";

export const loginUserSchema = z.object({
  email: z.email().trim(),
  password: z.string().min(6).max(128),
  role: z.enum(["admin", "cashier", "kiosk", "kitchen", "monitor", "customerDisplay", "payment"]),
});
export type LoginUserInput = z.infer<typeof loginUserSchema>;
export interface UserCreator {
  createUser(input: { email: string; password: string; disabled: boolean }): Promise<{ uid: string }>;
  setCustomUserClaims(uid: string, claims: { role: LoginUserInput["role"] }): Promise<void>;
  updateUser(uid: string, input: { disabled: boolean }): Promise<unknown>;
}
export class UserSetupError extends Error {}

/** 既存ユーザーには触らず、権限が揃うまで新しいユーザーを有効にしない。 */
export async function createLoginUser(auth: UserCreator, input: LoginUserInput) {
  const result = loginUserSchema.safeParse(input);
  if (!result.success) throw new UserSetupError("メールアドレス・role・パスワード（6〜128文字）を確認してください。");
  const { email, password, role } = result.data;
  const user = await auth.createUser({ email, password, disabled: true });
  try {
    await auth.setCustomUserClaims(user.uid, { role });
    await auth.updateUser(user.uid, { disabled: false });
  } catch {
    throw new UserSetupError(`UID ${user.uid} の権限設定または有効化に失敗しました。ログイン可能な状態は保証されないため、Firebase Consoleで状態とroleを確認してください。ユーザーは自動削除していません。`);
  }
  return user.uid;
}
