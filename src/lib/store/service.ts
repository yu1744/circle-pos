import "server-only";
import type { Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { audit } from "@/lib/audit/service";
import { requirePermission } from "@/lib/permissions/service";
import { storeSettingsOf, storeSettingsSchema, type StoreSettings } from "./domain";

const ref = () => firebaseAdmin().db.collection("settings").doc("store");
/** トランザクション内では、ほかの読み取りと同じく書き込みより前に呼ぶ。 */
export async function readStoreSettings(tx?: Transaction) {
  const doc = tx ? await tx.get(ref()) : await ref().get();
  return storeSettingsOf(doc.data());
}

/** 店舗の情報を変える。すべてのレシートに効くので既定では責任者だけができ（権限タブで切り替えられる）、変えた項目を操作ログに残す。 */
export async function saveStoreSettings(uid: string, input: unknown) {
  const { staffToken, ...next } = storeSettingsSchema.parse(input);
  const { db } = firebaseAdmin();
  return db.runTransaction(async tx => {
    const current = await readStoreSettings(tx);
    const staff = await requirePermission(tx, staffToken, "storeSettings");
    const show = (key: keyof StoreSettings, value: StoreSettings[keyof StoreSettings]) => key === "address" ? (value as string[]).join(" / ") : key === "poweredBy" ? (value ? "印字する" : "印字しない") : String(value);
    const changed = (Object.keys(next) as (keyof StoreSettings)[]).filter(key => show(key, current[key]) !== show(key, next[key]));
    if (!changed.length) return { ok: true };
    tx.set(ref(), { ...next, updatedAt: Date.now(), updatedBy: uid, updatedStaffName: staff.staffName });
    audit(tx, "settings.store", { uid, ...staff, target: { type: "settings", id: "store" }, details: Object.fromEntries(changed.map(key => [key, `${show(key, current[key]) || "（空）"} → ${show(key, next[key]) || "（空）"}`])) });
    return { ok: true };
  });
}
