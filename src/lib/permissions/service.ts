import "server-only";
import type { Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { audit } from "@/lib/audit/service";
import { requireStaff } from "@/lib/staff/service";
import { managerRequired, permissionChanges, permissionsSaveSchema, type PermissionKey } from "./domain";
import { permissionsRef, readPermissions } from "./settings";

export { readPermissions };

/**
 * 操作の前に呼ぶ。権限の設定を同じトランザクションで読み、責任者だけの操作なら責任者かも確かめる（requireStaff と同じく書き込みより前に呼ぶ）。
 * 設定を同じトランザクションで読むので、操作の途中で権限が変わったら、その操作はやり直しになって新しい設定で判定される。
 */
export async function requirePermission(tx: Transaction, staffToken: unknown, key: PermissionKey) {
  const permissions = await readPermissions(tx);
  return requireStaff(tx, staffToken, { manager: managerRequired(permissions, key) });
}

/** 権限を変える。担当者が自分で権限を開けられないよう、この設定に関係なくいつも責任者だけができ、変えた操作を操作ログに残す。 */
export async function savePermissions(uid: string, input: unknown) {
  const { staffToken, permissions: next } = permissionsSaveSchema.parse(input);
  const { db } = firebaseAdmin();
  return db.runTransaction(async tx => {
    const current = await readPermissions(tx);
    const staff = await requireStaff(tx, staffToken, { manager: true });
    const changes = permissionChanges(current, next);
    if (!changes.length) return { ok: true };
    tx.set(permissionsRef(), { ...next, updatedAt: Date.now(), updatedBy: uid, updatedStaffName: staff.staffName });
    audit(tx, "settings.permissions", { uid, ...staff, target: { type: "settings", id: "permissions" }, details: Object.fromEntries(changes.map(c => [c.label, c.change])) });
    return { ok: true };
  });
}
