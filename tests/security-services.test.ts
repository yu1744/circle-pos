import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transpileModule, ModuleKind, ScriptTarget } from "typescript";
import * as staffDomain from "../src/lib/staff/domain";
import * as pin from "../src/lib/staff/pin";
import * as recommendationDomain from "../src/lib/recommendations/domain";
import * as surveyDomain from "../src/lib/surveys/domain";
import { z } from "zod";
import * as orderDomain from "../src/lib/orders/domain";
import * as requestBody from "../src/lib/request-body";
import * as crypto from "node:crypto";
import * as deviceDomain from "../src/lib/devices/domain";
class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
function memoryDb() {
  const docs = new Map<string, Record<string, any>>();
  const ref = (path: string): any => ({ path, id: path.split("/").at(-1), doc: (id: string) => ref(`${path}/${id}`), where: () => ref(path), limit: () => ref(path) });
  const snapshot = (r: any) => ({ id: r.id, exists: docs.has(r.path), get: (key: string) => docs.get(r.path)?.[key] });
  const tx: any = {
    get: async (r: any) => r.path === "staff" ? { empty: false, size: 1, docs: [snapshot(ref("staff/manager"))] } : snapshot(r),
    getAll: async (...refs: any[]) => refs.map(snapshot),
    set: (r: any, data: any, opts?: any) => docs.set(r.path, { ...(opts?.merge ? docs.get(r.path) : {}), ...data }),
    update: (r: any, data: any) => docs.set(r.path, { ...docs.get(r.path), ...data }),
    create: (r: any, data: any) => { assert.equal(docs.has(r.path), false, "同じ注文の回答は上書きしない"); docs.set(r.path, data); },
    delete: (r: any) => docs.delete(r.path),
  };
  return { docs, tx, db: { collection: (name: string) => ref(name), runTransaction: async (fn: any) => fn(tx) } };
}
/** Execute the actual service source with only external I/O replaced; no live Firebase is contacted. */
function load(file: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}): any {
  const exports = {};
  const code = transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText;
  runInNewContext(code, { exports, require: (name: string) => {
    if (name in dependencies) return dependencies[name];
    throw new Error(`予期しない依存: ${name}`);
  }, Date, Buffer, ...globals });
  return exports;
}
function staffService() {
  const memory = memoryDb();
  const service = load("src/lib/staff/service.ts", {
    "server-only": {}, "firebase-admin/firestore": {}, "@/lib/firebase/admin": { firebaseAdmin: () => ({ db: memory.db }) },
    "@/lib/http": { HttpError }, "./domain": staffDomain, "./pin": pin,
    "@/lib/audit/service": { audit() {} }, "node:crypto": { randomBytes: () => Buffer.alloc(32) },
    "@/lib/printer/service": {}, "@/lib/permissions/domain": { managerRequired: () => true }, "@/lib/permissions/settings": { readPermissions: async () => ({}) },
  });
  const token = "a".repeat(64), managerToken = "b".repeat(64);
  memory.docs.set("staff/member", { name: "担当", code: "2", active: true, manager: false, hasPin: true, sortOrder: 0 });
  memory.docs.set("staff/manager", { name: "責任者", code: "1", active: true, manager: true });
  for (const [value, staffId] of [[token, "member"], [managerToken, "manager"]]) memory.docs.set(`staffSessions/${pin.hashStaffToken(value)}`, { staffId, expiresAt: Date.now() + 60_000 });
  memory.docs.set("staffSecrets/member", { ...pin.hashPin("4826"), failures: 0 });
  memory.docs.set("staffCodes/2", { staffId: "member" });
  return { ...memory, service, token, managerToken };
}
test("本人のパス変更は既存セッションを失効し、新しいパスでのみ再認証できる", async () => {
  const { service, tx, token } = staffService();
  await service.requireStaff(tx, token);
  await service.changeOwnPin({ staffToken: token, currentPin: "4826", newPin: "9274" }, "uid");
  await assert.rejects(service.requireStaff(tx, token), { status: 401 });
  await assert.rejects(service.signInStaff("uid", { code: "2", pin: "4826" }));
  const signed = await service.signInStaff("uid", { code: "2", pin: "9274" });
  assert.equal((await service.requireStaff(tx, signed.token)).staffId, "member");
});
test("責任者によるパス再設定・無効化後の再有効化でも古いセッションは復活しない", async () => {
  for (const reset of [true, false]) {
    const { service, tx, token, managerToken } = staffService();
    const input = { name: "担当", code: "2", active: true, manager: false, sortOrder: 0, pin: reset ? "9274" : "" };
    await service.saveStaff("member", "uid", { ...input, active: reset }, managerToken);
    if (!reset) await service.saveStaff("member", "uid", input, managerToken);
    await assert.rejects(service.requireStaff(tx, token), { status: 401 });
  }
});
test("アンケートAPIは番号札なし・存在しない注文を拒否し、同一注文の別QR・別requestIdでも1回答にする", async () => {
  const memory = memoryDb();
  const route = load("src/app/api/surveys/route.ts", {
    zod: { z: {} }, "@/lib/http": { api: (fn: any) => fn(), authorize: () => { throw new Error("list not allowed"); }, body: (r: Request) => r.json(), HttpError },
    "@/lib/firebase/admin": { firebaseAdmin: () => ({ db: memory.db }) }, "@/lib/devices/domain": deviceDomain,
    "@/lib/staff/service": {}, "@/lib/staff/domain": staffDomain, "@/lib/surveys/domain": surveyDomain,
  });
  const payload = { requestId: "00000000-0000-4000-8000-000000000001", department: "it", rating: 5, comment: "first" };
  const submit = (changes: object) => route.POST(new Request("https://example.com/api/surveys", { method: "POST", body: JSON.stringify({ ...payload, ...changes }) }));
  await assert.rejects(submit({}));
  await assert.rejects(submit({ ticket: "KRCmissing" }), { status: 404 });
  assert.equal(memory.docs.size, 0);
  memory.docs.set("orders/order1", { callNumber: "A-01" });
  await submit({ ticket: "A-01-KRCorder1" });
  const again = await submit({ ticket: "https://example.com/wait/KRCorder1", requestId: "00000000-0000-4000-8000-000000000002", comment: "second" });
  assert.equal(again.alreadySubmitted, true);
  assert.equal(memory.docs.get("surveyResponses/order1")?.comment, "first");
  assert.equal([...memory.docs.keys()].filter(path => path.startsWith("surveyResponses/")).length, 1);
});

test("初期責任者はadminの明示許可がある登録だけを受け付け、初期状態でも削除には担当認証が必要", async () => {
  const { service, tx, docs } = staffService();
  const get = tx.get;
  tx.get = async (ref: any) => ref.path === "staff" ? { empty: true, size: 0, docs: [] } : get(ref);
  const input = { name: "初期責任者", code: "3", active: true, manager: true, sortOrder: 0, pin: "5829" };
  await assert.rejects(service.saveStaff("first", "uid", input, undefined), { status: 403 });
  assert.equal(docs.has("staff/first"), false);
  await assert.rejects(service.deleteStaff("member", undefined, "uid"), { status: 400 });
  await service.saveStaff("first", "uid", input, undefined, true);
  assert.equal(docs.get("staff/first")?.manager, true);
});


test("お客様表示・決済端末から注文完了APIや会計APIに進めず、失効確認付きの認証を使う", async () => {
  const checks: boolean[] = [];
  const http = load("src/lib/http.ts", {
    "server-only": {}, "next/server": { NextResponse: { json: (value: unknown, init: ResponseInit) => Response.json(value, init) } },
    zod: { ZodError: z.ZodError }, "./request-body": requestBody,
    "@/lib/firebase/admin": { firebaseAdmin: () => ({ auth: { verifyIdToken: async (role: string, revoked: boolean) => { checks.push(revoked); return { uid: "test", role }; } } }) },
  });
  let transitions = 0;
  const route = load("src/app/api/orders/[orderId]/[action]/route.ts", {
    zod: { z }, "@/lib/http": http, "@/lib/orders/domain": orderDomain, "@/lib/staff/domain": staffDomain,
    "@/lib/orders/service": { transition: () => { transitions++; return { ok: true }; } },
    "@/lib/square/service": {}, "@/lib/coupons/service": {}, "@/lib/square/manual": {}, "@/lib/orders/edit-service": {},
  });
  for (const role of ["customerDisplay", "payment", "unknown"]) {
    const response = await route.POST(new Request("https://example.com", { method: "POST", headers: { Authorization: `Bearer ${role}` } }), { params: Promise.resolve({ orderId: "order1", action: "complete" }) });
    assert.equal(response.status, 403);
  }
  assert.equal(transitions, 0);
  const permitted = await route.POST(new Request("https://example.com", { method: "POST", headers: { Authorization: "Bearer cashier" } }), { params: Promise.resolve({ orderId: "order1", action: "complete" }) });
  assert.equal(permitted.status, 200);
  assert.equal(transitions, 1);
  assert.equal(checks.every(Boolean), true);
});

test("プリンタ認証は同文字数・異なるバイト数の不正な合言葉を例外なく拒否する", () => {
  const dependencies: Record<string, unknown> = {};
  for (const name of ["server-only", "@/lib/firebase/admin", "@/lib/wait/domain", "@/lib/devices/service", "@/lib/devices/domain", "@/lib/http", "./powered-by", "./payment-layout", "@/lib/store/service", "@/lib/store/logo", "./failure", "@/lib/store/domain"]) dependencies[name] = {};
  dependencies["node:crypto"] = crypto;
  dependencies["./epson"] = { createThrottle: () => () => true };
  const service = load("src/lib/printer/service.ts", dependencies, { process: { env: { EPSON_SDP_SECRET: "abcd" } }, URL });
  assert.equal(service.printerAuthorized(new Request("https://example.com?key=abcd")), true);
  assert.equal(service.printerAuthorized(new Request("https://example.com?key=あいうえ")), false);
  assert.equal(service.printerAuthorized(new Request("https://example.com?key=wrong")), false);
});


test("おすすめ設定APIはメニュー編集権限を確認して保存し、不正条件・権限なしでは書き込まない", async () => {
  const memory = memoryDb();
  let allowed = false, audited = 0;
  const route = load("src/app/api/products/recommendations/route.ts", {
    zod: { z }, "@/lib/http": { api: (fn: any) => fn(), authorize: async (_: Request, roles: string[]) => { assert.deepEqual(roles.join(","), "cashier"); return { uid: "uid" }; }, body: (r: Request) => r.json() },
    "@/lib/firebase/admin": { firebaseAdmin: () => ({ db: memory.db }) },
    "@/lib/permissions/service": { requirePermission: async (_: unknown, token: string, permission: string) => { assert.equal(token, "a".repeat(64)); assert.equal(permission, "menuEdit"); if (!allowed) throw new HttpError(403, "denied"); return { staffId: "manager", staffName: "責任者" }; } },
    "@/lib/staff/domain": staffDomain, "@/lib/recommendations/domain": recommendationDomain,
    "@/lib/audit/service": { audit: () => { audited++; } },
  });
  const submit = (rules: unknown) => route.POST(new Request("https://example.com", { method: "POST", body: JSON.stringify({ rules, staffToken: "a".repeat(64) }) }));
  const rules = [{ from: "フード", to: "ドリンク" }];
  await assert.rejects(submit(rules), { status: 403 });
  assert.equal(memory.docs.size, 0);
  allowed = true;
  await assert.rejects(submit([{ from: "フード", to: "フード" }]));
  assert.equal(memory.docs.size, 0);
  await submit(rules);
  assert.equal(JSON.stringify(memory.docs.get("settings/recommendations")?.rules), JSON.stringify(rules));
  assert.equal(audited, 1);
});
