import "server-only";
import type { Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { audit } from "@/lib/audit/service";
import { requirePermission } from "@/lib/permissions/service";
import { deviceSettingsOf, deviceSettingsSchema } from "./domain";

const ref = () => firebaseAdmin().db.collection("settings").doc("devices");
/** トランザクション内では、ほかの読み取りと同じく書き込みより前に呼ぶ。 */
export async function readDeviceSettings(tx?: Transaction) {
  const doc = tx ? await tx.get(ref()) : await ref().get();
  return deviceSettingsOf(doc.data());
}

/** 機器の使用・不使用を切り替える。全端末に効くので既定では責任者だけができ（権限タブで切り替えられる）、操作ログに残す。 */
export async function saveDeviceSettings(uid: string, input: unknown) {
  const { staffToken, ...next } = deviceSettingsSchema.parse(input);
  const { db } = firebaseAdmin();
  return db.runTransaction(async tx => {
    const current = await readDeviceSettings(tx);
    const staff = await requirePermission(tx, staffToken, "deviceSettings");
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter(key => current[key] !== next[key]);
    if (!changed.length) return { ok: true };
    tx.set(ref(), { ...next, updatedAt: Date.now(), updatedBy: uid, updatedStaffName: staff.staffName });
    audit(tx, "settings.devices", { uid, ...staff, target: { type: "settings", id: "devices" }, details: Object.fromEntries(changed.map(key => [key, `${current[key] ? "オン" : "オフ"} → ${next[key] ? "オン" : "オフ"}`])) });
    return { ok: true };
  });
}
