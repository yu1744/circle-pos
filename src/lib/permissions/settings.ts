import "server-only";
import type { Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { permissionsOf } from "./domain";

/**
 * 権限の設定（settings/permissions）の読み書きの場所。担当者の処理（staff/service）からも読むので、
 * requireStaff を使う service.ts とは分けておく（読み込みが循環しないように）。
 */
export const permissionsRef = () => firebaseAdmin().db.collection("settings").doc("permissions");
/** トランザクション内では、ほかの読み取りと同じく書き込みより前に呼ぶ。 */
export async function readPermissions(tx?: Transaction) {
  const doc = tx ? await tx.get(permissionsRef()) : await permissionsRef().get();
  return permissionsOf(doc.data());
}
