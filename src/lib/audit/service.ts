import "server-only";
import type { Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import type { AuditAction, AuditEntry } from "./domain";

type Entry = Omit<AuditEntry, "id" | "at">;
/**
 * 操作ログを書く。元の操作と同じトランザクションで書き、操作だけ成功してログが残らないことをなくす。
 * トランザクション内では、ほかの書き込みと同じく読み取りのあとに呼ぶこと。
 */
export function audit(tx: Transaction | null, action: AuditAction, entry: Omit<Entry, "action">) {
  const { db } = firebaseAdmin();
  const ref = db.collection("auditLogs").doc();
  const value = { action, at: Date.now(), ...entry, staffId: entry.staffId ?? null, staffName: entry.staffName ?? null, target: entry.target ?? null, details: entry.details ?? {} };
  if (tx) tx.create(ref, value);
  else return ref.create(value);
}
