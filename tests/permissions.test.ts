import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PERMISSIONS, PERMISSIONS, managerRequired, permissionChanges, permissionsOf, permissionsSaveSchema, permitted } from "../src/lib/permissions/domain";

test("権限の設定がない・知らない値のときは、操作ごとの既定（権限タブを作る前と同じ）にする", () => {
  assert.deepEqual(permissionsOf(undefined), DEFAULT_PERMISSIONS);
  assert.deepEqual(permissionsOf({ orderRefund: "everyone", menuEdit: 1 }), DEFAULT_PERMISSIONS);
  assert.equal(permissionsOf({ orderRefund: "staff" }).orderRefund, "staff");
  assert.equal(DEFAULT_PERMISSIONS.orderRefund, "manager");
  assert.equal(DEFAULT_PERMISSIONS.couponCampaign, "manager");
  assert.equal(DEFAULT_PERMISSIONS.menuEdit, "staff");
  assert.equal(DEFAULT_PERMISSIONS.menuStock, "staff");
});

test("責任者は設定に関係なくでき、担当者は「担当者ならだれでも」の操作だけできる。担当者なしでは何もできない", () => {
  const settings = permissionsOf({ couponIssue: "staff" });
  const clerk = { signedIn: true, manager: false }, manager = { signedIn: true, manager: true }, nobody = { signedIn: false, manager: false };
  assert.equal(managerRequired(settings, "orderRefund"), true);
  assert.equal(managerRequired(settings, "couponIssue"), false);
  assert.equal(permitted(settings, "couponIssue", clerk), true);
  assert.equal(permitted(settings, "orderRefund", clerk), false);
  assert.equal(permitted(settings, "orderRefund", manager), true);
  assert.equal(permitted(settings, "menuEdit", nobody), false);
});

test("権限の保存は、全部の操作の値をそろえて送らないと断る（送らなかった操作が既定に戻らないように）", () => {
  const staffToken = "a".repeat(64);
  assert.equal(permissionsSaveSchema.safeParse({ staffToken, permissions: DEFAULT_PERMISSIONS }).success, true);
  const { orderRefund: _, ...missing } = DEFAULT_PERMISSIONS;
  assert.equal(permissionsSaveSchema.safeParse({ staffToken, permissions: missing }).success, false);
  assert.equal(permissionsSaveSchema.safeParse({ staffToken, permissions: { ...DEFAULT_PERMISSIONS, orderRefund: "anyone" } }).success, false);
  assert.equal(permissionsSaveSchema.safeParse({ staffToken, permissions: { ...DEFAULT_PERMISSIONS, permissions: "staff" } }).success, false, "権限の変更そのものは切り替えられない");
});

test("操作ログには、変えた操作だけを「前 → 後」で残す", () => {
  const next = { ...DEFAULT_PERMISSIONS, auditView: "staff" as const };
  assert.deepEqual(permissionChanges(DEFAULT_PERMISSIONS, next), [{ key: "auditView", label: PERMISSIONS.find(p => p.key === "auditView")!.label, change: "責任者だけ → 担当者ならだれでも" }]);
  assert.deepEqual(permissionChanges(DEFAULT_PERMISSIONS, DEFAULT_PERMISSIONS), []);
});
