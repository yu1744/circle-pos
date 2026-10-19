import { test } from "node:test";
import assert from "node:assert/strict";
import { AUDIT_ACTIONS, AUDIT_GROUPS, auditQuerySchema } from "../src/lib/audit/domain";

test("操作ログの種類はすべていずれかの区分に入る", () => {
  for (const action of Object.keys(AUDIT_ACTIONS)) assert.ok(AUDIT_GROUPS.some(g => action.startsWith(g.prefix)), action);
});
test("操作ログの取得は期間が正しく、区分は決まったものだけ", () => {
  assert.equal(auditQuerySchema.safeParse({ staffToken: "x", from: "2026-10-19", to: "2026-10-19" }).success, true);
  assert.equal(auditQuerySchema.safeParse({ staffToken: "x", from: "2026-10-20", to: "2026-10-19" }).success, false);
  assert.equal(auditQuerySchema.safeParse({ staffToken: "x", from: "2026-10-19", to: "2026-10-19", group: "staff." }).success, true);
  assert.equal(auditQuerySchema.safeParse({ staffToken: "x", from: "2026-10-19", to: "2026-10-19", group: "secret." }).success, false);
});
