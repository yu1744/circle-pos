import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host || !/^(127\.0\.0\.1|localhost):\d+$/.test(host)) throw new Error("ローカルの FIRESTORE_EMULATOR_HOST が必要です。本番では実行できません。");
const project = "demo-security-audit";
const base = `http://${host}/v1/projects/${project}/databases/(default)/documents`;
function token(role: string) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none", typ: "JWT" })}.${encode({ sub: `test-${role}`, user_id: `test-${role}`, aud: project, iss: `https://securetoken.google.com/${project}`, iat: now, exp: now + 3600, role, firebase: { identities: {}, sign_in_provider: "custom" } })}.`;
}
const paths: Record<string, string[]> = {
  "products/p1": ["kiosk", "kitchen", "cashier"],
  "orders/o1": ["kitchen", "cashier"],
  "calls/c1": ["monitor", "kitchen", "cashier", "kiosk"],
  "registerState/current": ["kiosk", "kitchen", "monitor", "cashier", "payment", "customerDisplay"],
  "registerSessions/s1": ["cashier"],
  "registerSessions/s1/events/e1": ["cashier"],
  "staff/s1": ["cashier"],
  "staffSecrets/s1": [], "staffSessions/s1": [], "surveyResponses/o1": [],
  "orders/o1/paymentAttempts/a1": [], "printJobs/j1": [],
  "settings/store": ["kiosk", "kitchen", "monitor", "cashier", "payment", "customerDisplay"],
  "settings/devices": ["cashier"], "settings/storeLogo": ["cashier"],
  "settings/recommendations": ["cashier", "kiosk"],
  "settings/couponCampaign": ["cashier", "kiosk"],
  "paymentRelays/r1": ["cashier", "payment"],
  "customerDisplays/d1": ["cashier", "customerDisplay"],
  "printerStatus/p1": ["cashier"], "waitStats/current": ["kiosk"],
};
const adminReadable = new Set(Object.keys(paths).filter(path => !["staffSecrets/s1", "staffSessions/s1", "surveyResponses/o1", "orders/o1/paymentAttempts/a1", "printJobs/j1"].includes(path)));
test("Firestoreルール：端末別読み取り・匿名拒否・全クライアント書き込み拒否", async () => {
  for (const path of Object.keys(paths)) {
    const seed = await fetch(`${base}/${path}`, { method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: JSON.stringify({ fields: { status: { stringValue: "waiting" } } }) });
    assert.equal(seed.status, 200, `seed ${path}`);
  }
  for (const role of ["anonymous", "unknown", "admin", "cashier", "kiosk", "kitchen", "monitor", "payment", "customerDisplay"]) {
    const headers: Record<string, string> = role === "anonymous" ? {} : { Authorization: `Bearer ${token(role)}` };
    for (const [path, allowed] of Object.entries(paths)) {
      const expected = role === "admin" ? adminReadable.has(path) : allowed.includes(role);
      const response = await fetch(`${base}/${path}`, { headers });
      assert.equal(response.status, expected ? 200 : 403, `${role} read ${path}: ${await response.text()}`);
      for (const method of ["PATCH", "DELETE"]) {
        const write = await fetch(`${base}/${path}`, { method, headers: { ...headers, "Content-Type": "application/json" }, ...(method === "PATCH" ? { body: JSON.stringify({ fields: { role: { stringValue: "admin" }, huge: { stringValue: "x".repeat(1000) } } }) } : {}) });
        assert.equal(write.status, 403, `${role} ${method} ${path}`);
      }
    }
    const create = await fetch(`${base}/staff/escalation-${role}`, { method: "PATCH", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ fields: { manager: { booleanValue: true } } }) });
    assert.equal(create.status, 403, `${role} create privileged staff`);
    for (const collection of ["orders", "staff", "customerDisplays", "paymentRelays", "surveyResponses"]) {
      const path = Object.keys(paths).find(path => path.startsWith(`${collection}/`))!;
      const expected = role === "admin" ? adminReadable.has(path) : paths[path].includes(role);
      const response = await fetch(`${base}/${collection}`, { headers });
      assert.equal(response.status, expected ? 200 : 403, `${role} list ${collection}`);
    }
  }
  // The exact rules under review are recorded alongside the run's output.
  assert.match(readFileSync("firestore.rules", "utf8"), /match \/\{document=\*\*\}/);
});
