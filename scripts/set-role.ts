import { resolve } from "node:path";
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const [uid, role] = process.argv.slice(2);
if (!uid || !["kiosk", "kitchen", "monitor", "cashier", "admin", "customerDisplay", "payment"].includes(role)) {
  throw new Error("Usage: npm run set-role -- FIREBASE_AUTH_UID kiosk|kitchen|monitor|cashier|admin|customerDisplay|payment");
}
const projectId = process.env.FIREBASE_PROJECT_ID;
if (!projectId) throw new Error(".env.local に FIREBASE_PROJECT_ID を設定してください。認証にはサービスアカウントの秘密鍵JSONを使用します。");
const app = initializeApp({ projectId, credential: cert(resolve(process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "service-account.local.json")) });
const auth = getAuth(app);
const user = await auth.getUser(uid);
await auth.setCustomUserClaims(uid, { ...user.customClaims, role });
if (role === "admin") console.warn("警告: admin は全画面・全APIを操作できます。開発・運営端末にだけ割り当ててください。");
console.log(`Role '${role}' assigned. Sign out and sign in on the target device.`);
