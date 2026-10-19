import "server-only";
import type { Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { staffIdSchema } from "@/lib/register/domain";
import { staffInputSchema } from "./domain";

/** お金を扱う操作の前に呼ぶ。トランザクション内の読み取りなので、書き込みより前に呼ぶこと。 */
export async function requireStaff(tx: Transaction, staffId: unknown) {
  const id = staffIdSchema.safeParse(staffId);
  if (!id.success) throw new HttpError(400, "担当者を選んでください。");
  const doc = await tx.get(firebaseAdmin().db.collection("staff").doc(id.data));
  if (!doc.exists || !doc.get("active")) throw new HttpError(409, "選択中の担当者は登録されていないか、無効になっています。担当者を選び直してください。");
  return { staffId: doc.id, staffName: doc.get("name") as string };
}
export async function saveStaff(staffId: string, uid: string, input: unknown) {
  staffIdSchema.parse(staffId);
  const data = staffInputSchema.parse(input);
  const { db } = firebaseAdmin();
  const ref = db.collection("staff").doc(staffId);
  return db.runTransaction(async tx => {
    const doc = await tx.get(ref);
    tx.set(ref, { ...data, ...(doc.exists ? {} : { createdAt: Date.now(), createdBy: uid }), updatedAt: Date.now(), updatedBy: uid }, { merge: true });
    return { ok: true };
  });
}
