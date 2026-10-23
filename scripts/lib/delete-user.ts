import { UserSetupError } from "./create-user";

/** 確認したUID以外は削除しない。Firestoreの担当者・注文・売上には触れない。 */
export async function deleteLoginUser(auth: { deleteUser(uid: string): Promise<void> }, uid: string, confirmation: string) {
  if (!uid || confirmation !== `DELETE ${uid}`) throw new UserSetupError("確認文字列が一致しません。ユーザーは削除していません。");
  await auth.deleteUser(uid);
}
