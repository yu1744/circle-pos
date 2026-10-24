import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { transpileModule, ModuleKind, ScriptTarget } from "typescript";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import * as crypto from "node:crypto";
import { z } from "zod";
import * as staff from "../src/lib/staff/domain";
import * as coupons from "../src/lib/coupons/domain";
import * as orders from "../src/lib/orders/domain";
import * as products from "../src/lib/products/domain";
const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host || !/^(127\.0\.0\.1|localhost):\d+$/.test(host)) throw new Error("ローカルエミュレーターのみで実行できます。");
const runId = crypto.randomUUID();
const sessionId = `lottery-${runId}`;
const app = initializeApp({ projectId: "demo-security-audit" }, "lottery-test");
const db = getFirestore(app);
after(async () => { await db.terminate(); await deleteApp(app); });
class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
const dependencies: Record<string, unknown> = {
  "server-only": {}, "node:crypto": crypto, zod: { z }, "firebase-admin/firestore": { FieldValue },
  "@/lib/firebase/admin": { firebaseAdmin: () => ({ db }) }, "@/lib/http": { HttpError },
  "@/lib/staff/service": { requireStaff: async () => ({ staffId: "test", staffName: "検証" }) }, "@/lib/staff/domain": staff,
  "@/lib/register/service": { requireOpenSession: async () => db.collection("registerSessions").doc(sessionId) },
  "@/lib/store/service": { readStoreSettings: async () => ({ taxMode: "inclusive" }) },
  "@/lib/printer/service": { prepareTicket: async () => ({ problem: null, print: () => "test-job" }) },
  "@/lib/audit/service": { audit() {} }, "@/lib/coupons/domain": coupons, "@/lib/orders/domain": orders, "@/lib/products/domain": products,
};
const exports: Record<string, any> = {};
// Firestore checks Promise identity; execute the transpiled module in Node's own realm.
const compiled = transpileModule(readFileSync("src/lib/lottery/gift-service.ts", "utf8"), { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText;
new Function("require", "exports", compiled)((key: string) => { if (!(key in dependencies)) throw new Error(key); return dependencies[key]; }, exports);
const redeem = exports.redeemGift;
async function seed(code: string, productId: string, stock: number) {
  await db.doc(`coupons/${code}`).set({ type: "product", immediate: true, productId, productName: "無料商品", value: 0, status: "active", validUntil: "2099-12-31" });
  await db.doc(`products/${productId}`).set({ name: "無料商品", price: 200, isAvailable: true, requiresCooking: true, stock });
  await db.doc(`registerSessions/${sessionId}`).set({ salesCount: 0 });
}
test("同じ無料商品券の同時読取は1件だけ成功し、在庫と会計件数も1回だけ更新する", async () => {
  const code = coupons.couponCode(crypto.randomBytes(12)), productId = `lottery-concurrent-${runId}`;
  await seed(code, productId, 2);
  const results = await Promise.allSettled([redeem("a", { code, staffToken: "a".repeat(64) }), redeem("b", { code, staffToken: "a".repeat(64) })]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1, JSON.stringify(results.map(result => result.status === "rejected" ? String(result.reason) : "ok")));
  const result = results.find(result => result.status === "fulfilled") as PromiseFulfilledResult<any>;
  const order = (await db.doc(`orders/${result.value.orderId}`).get()).data()!;
  assert.equal(order.totalAmount, 0); assert.equal(order.paymentStatus, "paid"); assert.equal(order.kitchenStatus, "queued");
  assert.equal((await db.doc(`products/${productId}`).get()).get("stock"), 1);
  assert.equal((await db.doc(`registerSessions/${sessionId}`).get()).get("salesCount"), 1);
});
test("残数1に異なる2枚の無料券が同時に来ても在庫は負にならず、失敗した券を消費しない", async () => {
  const a = coupons.couponCode(crypto.randomBytes(12)), b = coupons.couponCode(crypto.randomBytes(12)), productId = `lottery-last-item-${runId}`;
  await seed(a, productId, 1); await seed(b, productId, 1);
  const results = await Promise.allSettled([redeem("a", { code: a, staffToken: "a".repeat(64) }), redeem("b", { code: b, staffToken: "a".repeat(64) })]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1, JSON.stringify(results.map(result => result.status === "rejected" ? String(result.reason) : "ok")));
  assert.equal((await db.doc(`products/${productId}`).get()).get("stock"), 0);
  const states = await Promise.all([a, b].map(async code => (await db.doc(`coupons/${code}`).get()).get("status")));
  assert.deepEqual(states.sort(), ["active", "used"]);
});
