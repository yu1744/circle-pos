import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transpileModule, ModuleKind, ScriptTarget } from "typescript";
import * as staffDomain from "../src/lib/staff/domain";
import * as pin from "../src/lib/staff/pin";
import * as editDomain from "../src/lib/orders/edit";
import * as taxDomain from "../src/lib/orders/tax";
import * as lotteryDomain from "../src/lib/lottery/domain";
import * as couponDomain from "../src/lib/coupons/domain";
import * as productDomain from "../src/lib/products/domain";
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
  const ref = (path: string): any => ({ path, id: path.split("/").at(-1), doc: (id: string) => ref(`${path}/${id}`), get: async () => snapshot(ref(path)), where: () => ref(path), limit: () => ref(path) });
  const snapshot = (r: any) => ({ id: r.id, exists: docs.has(r.path), get: (key: string) => docs.get(r.path)?.[key], data: () => docs.get(r.path), ref: r });
  const tx: any = {
    get: async (r: any) => r.path === "paymentRelays" ? { empty: true, size: 0, docs: [] } : r.path === "staff" ? { empty: false, size: 1, docs: [snapshot(ref("staff/manager"))] } : snapshot(r),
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


function giftService() {
  const memory = memoryDb();
  let printed = 0;
  const service = load("src/lib/lottery/gift-service.ts", {
    "server-only": {}, "node:crypto": crypto, zod: { z }, "firebase-admin/firestore": { FieldValue: { increment: (n: number) => n } },
    "@/lib/firebase/admin": { firebaseAdmin: () => ({ db: memory.db }) }, "@/lib/http": { HttpError },
    "@/lib/staff/service": { requireStaff: async (_: unknown, token: string) => { if (token !== "a".repeat(64)) throw new HttpError(401, "denied"); return { staffId: "s1", staffName: "担当" }; } },
    "@/lib/staff/domain": staffDomain, "@/lib/register/service": { requireOpenSession: async () => memory.db.collection("registerSessions").doc("r1") },
    "@/lib/store/service": { readStoreSettings: async () => ({ taxMode: "exclusive" }) },
    "@/lib/printer/service": { prepareTicket: async () => ({ problem: null, print: () => { printed++; return "job1"; } }) },
    "@/lib/audit/service": { audit() {} }, "@/lib/coupons/domain": couponDomain, "@/lib/orders/domain": orderDomain, "@/lib/products/domain": productDomain,
  });
  memory.docs.set("coupons/CPN-AAAA-BBBB-CCCC", { type: "product", immediate: true, productId: "drink", productName: "ラムネ", status: "active", value: 0, validUntil: "2099-12-31" });
  memory.docs.set("products/drink", { name: "ラムネ", price: 150, taxRate: 8, requiresCooking: false, isAvailable: true, stock: 3 });
  const input = { code: "CPN-AAAA-BBBB-CCCC", staffToken: "a".repeat(64) };
  return { ...memory, service, input, printed: () => printed };
}
test("無料商品券だけで0円会計を作成し、在庫・券を1回だけ消費、抽選は再実行しない", async () => {
  const { service, input, docs, printed } = giftService();
  const result = await service.redeemGift("uid", input);
  const order = docs.get(`orders/${result.orderId}`)!;
  assert.equal(order.totalAmount, 0); assert.equal(order.paymentStatus, "paid"); assert.equal(order.taxMode, "exclusive");
  assert.equal(order.items.length, 1); assert.equal(order.items[0].price, 0); assert.equal(order.items[0].quantity, 1);
  assert.equal(order.kitchenStatus, "ready"); assert.equal(docs.get("products/drink")?.stock, 2);
  assert.equal(docs.get(`coupons/${input.code}`)?.status, "used"); assert.equal(printed(), 1);
  await assert.rejects(service.redeemGift("uid", input), { status: 409 });
  assert.equal(docs.get("products/drink")?.stock, 2); assert.equal(printed(), 1);
});
test("会計中の無料商品追加は合計・既存割引を変えず、調理商品なら厨房へ戻す", async () => {
  const { service, input, docs } = giftService();
  docs.set("products/drink", { ...docs.get("products/drink"), requiresCooking: true });
  docs.set("orders/order1", { items: [{ productId: "food", price: 500, quantity: 1 }], totalAmount: 400, discountAmount: 100, kitchenStatus: "ready", readyAt: 1, paymentStatus: "unpaid", fulfillmentStatus: "pending", callNumber: "A-01", createdAt: 1 });
  const result = await service.redeemGift("uid", { ...input, orderId: "order1" });
  assert.equal(result.totalAmount, 400);
  const order = docs.get("orders/order1")!;
  assert.equal(order.totalAmount, 400); assert.equal(order.discountAmount, 100); assert.equal(order.items.length, 2);
  assert.equal(order.items[1].price, 0); assert.equal(order.kitchenStatus, "queued");
});
test("無料商品券は在庫0・使用済み・不正な担当認証・存在しない注文で追加できない", async () => {
  for (const condition of ["stock", "used", "auth", "order"]) {
    const { service, input, docs } = giftService();
    if (condition === "stock") docs.set("products/drink", { ...docs.get("products/drink"), stock: 0 });
    if (condition === "used") docs.set(`coupons/${input.code}`, { ...docs.get(`coupons/${input.code}`), status: "used" });
    await assert.rejects(service.redeemGift("uid", { ...input, ...(condition === "auth" ? { staffToken: "b".repeat(64) } : {}), ...(condition === "order" ? { orderId: "missing" } : {}) }));
    assert.equal([...docs.keys()].filter(key => key.startsWith("orders/")).length, 0);
    assert.equal(docs.get("products/drink")?.stock, condition === "stock" ? 0 : 3);
  }
});


test("注文の再送で抽選を引き直さず、番号札1枚と当選券1枚だけを予約する", async () => {
  const memory = memoryDb();
  const printJobs: any[] = [];
  const lottery = load("src/lib/lottery/service.ts", {
    "server-only": {}, "node:crypto": crypto, "@/lib/firebase/admin": { firebaseAdmin: () => ({ db: memory.db }) },
    "@/lib/http": { HttpError }, "@/lib/permissions/service": {}, "@/lib/audit/service": { audit() {} },
    "@/lib/printer/service": { enqueue: (_: unknown, job: any) => { printJobs.push(job); return "lottery-job"; } },
    "@/lib/coupons/domain": couponDomain, "@/lib/orders/domain": orderDomain, "./domain": lotteryDomain,
  });
  const service = load("src/lib/orders/service.ts", {
    "server-only": {}, "node:crypto": crypto, "firebase-admin/firestore": {},
    "@/lib/firebase/admin": { firebaseAdmin: () => ({ db: memory.db }) }, "@/lib/http": { HttpError },
    "@/lib/register/service": { requireOpenSession: async () => memory.db.collection("registerSessions").doc("r1") },
    "@/lib/staff/service": {}, "@/lib/permissions/service": {}, "@/lib/audit/service": { audit() {} },
    "@/lib/coupons/service": {}, "@/lib/printer/service": { prepareTicket: async () => ({ problem: null, print: (data: any) => { printJobs.push({ kind: "ticket", data }); return "ticket-job"; } }) },
    "@/lib/lottery/service": { ...lottery, lotteryRoll: () => 0 }, "@/lib/coupons/campaign-service": { prepareCampaignCoupon: async () => ({ issue: () => [] }) },
    "@/lib/devices/domain": deviceDomain, "@/lib/wait/domain": {}, "./domain": orderDomain,
    "./tax": { orderAmounts: (items: any[]) => ({ total: items.reduce((sum, item) => sum + item.price * item.quantity, 0) }), taxBreakdown: () => [] },
    "@/lib/store/service": { readStoreSettings: async () => ({ taxMode: "inclusive" }) },
  });
  memory.docs.set("settings/lottery", { enabled: true, validDays: 1, updatedBy: "operator", prizes: [{ id: "win", name: "100円引き", type: "amount", probability: 100, value: 100 }] });
  memory.docs.set("products/food", { name: "フード", price: 500, isAvailable: true, requiresCooking: true, stock: 5 });
  const input = { requestId: "00000000-0000-4000-8000-000000000001", items: [{ productId: "food", quantity: 1 }] };
  const first = await service.createOrder("uid", input);
  const second = await service.createOrder("uid", input);
  assert.equal(first.lottery.code, second.lottery.code);
  assert.equal(printJobs.filter(job => job.kind === "coupons").length, 1);
  assert.equal(printJobs.filter(job => job.kind === "ticket").length, 1);
  assert.equal(printJobs.find(job => job.kind === "coupons").data.immediate, true);
  assert.equal(memory.docs.get("products/food")?.stock, 4);
  assert.equal(second.printJobId, "ticket-job");
  assert.equal(first.couponCount, 0);
  memory.docs.set(`orders/${first.id}`, { ...memory.docs.get(`orders/${first.id}`), campaignCoupons: ["next1", "next2"] });
  const retry = await service.createOrder("uid", input);
  assert.equal(retry.couponCount, 2);
  assert.equal(printJobs.length, 2);
});


test("無料商品と同じ通常商品を編集しても、無料品の数量・0円価格・券の消費を維持する", async () => {
  const memory = memoryDb();
  memory.docs.set("orders/order1", { items: [{ productId: "food", name: "通常品", price: 500, quantity: 1 }, { productId: "food", name: "無料品", price: 0, quantity: 1, rewardCouponCode: "CPN-AAAA-BBBB-CCCC" }], giftCouponCodes: ["CPN-AAAA-BBBB-CCCC"], kitchenStatus: "ready", paymentStatus: "unpaid", fulfillmentStatus: "pending", totalAmount: 500, callNumber: "A-01" });
  memory.docs.set("products/food", { name: "通常品", price: 500, isAvailable: true, stock: 10 });
  const service = load("src/lib/orders/edit-service.ts", {
    "server-only": {}, "firebase-admin/firestore": { FieldValue: { increment: (n: number) => n } }, "@/lib/firebase/admin": { firebaseAdmin: () => ({ db: memory.db }) },
    "@/lib/http": { HttpError }, "@/lib/staff/service": { requireStaff: async () => ({ staffId: "s1", staffName: "担当" }) },
    "@/lib/audit/service": { audit() {} }, "@/lib/coupons/service": { readCoupon: async () => null, releaseCoupon() {} },
    "./edit": editDomain, "./tax": taxDomain,
  });
  await service.editOrder("order1", "uid", { staffToken: "a".repeat(64), items: [{ productId: "food", quantity: 2 }] });
  const updated = memory.docs.get("orders/order1")!;
  assert.equal(updated.totalAmount, 1000);
  assert.equal(updated.items.length, 2);
  assert.equal(updated.items[1].price, 0); assert.equal(updated.items[1].quantity, 1); assert.equal(updated.items[1].rewardCouponCode, "CPN-AAAA-BBBB-CCCC");
  assert.equal(updated.giftCouponCodes.length, 1);
});


test("購入時発券は元の会計に使えず、抽選割引券は同じ会計と0円割引に使える", async () => {
  for (const kind of ["next", "lottery", "zero"]) {
    const memory = memoryDb();
    memory.docs.set("orders/order1", { items: [{ productId: "food", name: "フード", price: 500, quantity: 1 }], totalAmount: 500, paymentStatus: "unpaid", fulfillmentStatus: "pending", callNumber: "A-01" });
    memory.docs.set("products/food", { couponExcluded: false });
    memory.docs.set("coupons/CPN-AAAA-BBBB-CCCC", { issuedOrderId: "order1", immediate: kind !== "next", type: kind === "zero" ? "percent" : "amount", value: 100, validUntil: "2099-12-31", status: "active" });
    const service = load("src/lib/coupons/service.ts", {
      "server-only": {}, "@/lib/lottery/gift-service": {}, "node:crypto": crypto,
      "@/lib/firebase/admin": { firebaseAdmin: () => ({ db: memory.db }) }, "@/lib/http": { HttpError },
      "@/lib/staff/service": { requireStaff: async () => ({ staffId: "s1", staffName: "担当" }) }, "@/lib/permissions/service": {},
      "@/lib/audit/service": { audit() {} }, "@/lib/printer/service": {}, "@/lib/orders/tax": taxDomain, "./domain": couponDomain,
    });
    if (kind === "next") { await assert.rejects(service.applyCoupon("order1", "uid", { code: "CPN-AAAA-BBBB-CCCC", staffToken: "a".repeat(64) }), { status: 409 }); assert.equal(memory.docs.get("coupons/CPN-AAAA-BBBB-CCCC")?.status, "active"); }
    else {
      const result = await service.applyCoupon("order1", "uid", { code: "CPN-AAAA-BBBB-CCCC", staffToken: "a".repeat(64) });
      assert.equal(result.totalAmount, kind === "zero" ? 0 : 400);
      assert.equal(memory.docs.get("coupons/CPN-AAAA-BBBB-CCCC")?.status, "used");
    }
  }
});

test("クーポン再印刷でも購入時発券と抽選券の利用可否を保持する", async () => {
  for (const immediate of [false, true]) {
    const memory = memoryDb(); let printed: any = null;
    memory.docs.set("coupons/CPN-AAAA-BBBB-CCCC", { type: "amount", value: 100, note: "券", status: "active", validUntil: "2099-12-31", issuedOrderId: "order1", immediate });
    const service = load("src/lib/coupons/service.ts", {
      "server-only": {}, "@/lib/lottery/gift-service": {}, "node:crypto": crypto,
      "@/lib/firebase/admin": { firebaseAdmin: () => ({ db: memory.db }) }, "@/lib/http": { HttpError },
      "@/lib/staff/service": { requireStaff: async () => ({ staffId: "s1", staffName: "担当" }) }, "@/lib/permissions/service": {},
      "@/lib/audit/service": { audit() {} }, "@/lib/printer/service": { printerAvailable: async () => true, enqueue: (_: unknown, job: any) => { printed = job; } }, "@/lib/orders/tax": taxDomain, "./domain": couponDomain,
    });
    await service.reprintCoupon("uid", { code: "CPN-AAAA-BBBB-CCCC", staffToken: "a".repeat(64) });
    assert.equal(printed.data.immediate, immediate); assert.equal(printed.data.nextVisit, !immediate);
  }
});
