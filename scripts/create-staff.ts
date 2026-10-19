import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { staffCodeSchema, staffPinSchema } from "../src/lib/staff/domain";
import { hashPin } from "../src/lib/staff/pin";

/**
 * 担当者を1人作る（画面から登録できないとき・最初の責任者を用意するとき用）。
 * 使い方: npm run create-staff -- 名前 ID パス [--manager]
 * 同じIDがすでにあれば何も書かずに止まる。作った担当者は、初回の切り替えでパスの変更が必要になる。
 */
const args = process.argv.slice(2);
const manager = args.includes("--manager");
const [name, code, pin] = args.filter(a => a !== "--manager");
if (!name?.trim() || !staffCodeSchema.safeParse(code).success || !staffPinSchema.safeParse(pin).success) {
  throw new Error("Usage: npm run create-staff -- 名前 ID(数字1〜8桁) パス(数字4〜8桁) [--manager]");
}
const projectId = process.env.FIREBASE_PROJECT_ID;
if (!projectId) throw new Error(".env.local に FIREBASE_PROJECT_ID を設定してください。認証にはサービスアカウントの秘密鍵JSONを使用します。");
const app = initializeApp({ projectId, credential: cert(resolve(process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "service-account.local.json")) });
const db = getFirestore(app);
const staffId = randomUUID();
await db.runTransaction(async tx => {
  const codeRef = db.collection("staffCodes").doc(code);
  if ((await tx.get(codeRef)).exists) throw new Error(`ID「${code}」はすでに使われています。何も変更していません。`);
  const now = Date.now();
  const last = await tx.get(db.collection("staff").orderBy("sortOrder", "desc").limit(1));
  tx.set(codeRef, { staffId });
  tx.set(db.collection("staffSecrets").doc(staffId), { ...hashPin(pin), failures: 0, lockedUntil: 0, updatedAt: now });
  // スクリプトで決めたパスは関係者に知られている前提なので、初回の切り替えで変更してもらう。
  tx.set(db.collection("staff").doc(staffId), { name: name.trim(), code, active: true, manager, hasPin: true, mustChangePin: true, sortOrder: (last.empty ? 0 : last.docs[0].get("sortOrder") ?? 0) + 1, createdAt: now, createdBy: "script", updatedAt: now, updatedBy: "script" });
});
console.log(`担当者「${name.trim()}」（ID ${code}${manager ? "・責任者" : ""}）を作りました。初回の切り替えでパスの変更が必要です。staffId=${staffId}`);
