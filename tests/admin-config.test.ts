import { test } from "node:test";
import assert from "node:assert/strict";
import { adminConfig } from "../src/lib/firebase/admin-config";

test("ローカルでは従来の秘密鍵パスを維持する", () => {
  assert.deepEqual(adminConfig({ FIREBASE_PROJECT_ID: "example" }), { projectId: "example", useAdc: false, keyPath: "service-account.local.json" });
  assert.equal(adminConfig({ FIREBASE_PROJECT_ID: "example", FIREBASE_SERVICE_ACCOUNT_PATH: "./custom.json" }).keyPath, "./custom.json");
});
test("App Hostingではローカルの鍵設定が残っていてもADCを使う", () => {
  assert.deepEqual(adminConfig({ FIREBASE_PROJECT_ID: "example", K_SERVICE: "backend", FIREBASE_ADMIN_AUTH_MODE: "service-account", FIREBASE_SERVICE_ACCOUNT_PATH: "./missing.json" }), { projectId: "example", useAdc: true, keyPath: null });
  assert.equal(adminConfig({ FIREBASE_PROJECT_ID: "example", FIREBASE_ADMIN_AUTH_MODE: "adc" }).useAdc, true);
});
test("設定不足・認証モードの誤記は拒否する", () => {
  assert.throws(() => adminConfig({}));
  assert.throws(() => adminConfig({ FIREBASE_PROJECT_ID: "example", FIREBASE_ADMIN_AUTH_MODE: "adcc" }));
});
test("App Hostingでプロジェクトを指定していなければ、デプロイ先のプロジェクト（FIREBASE_CONFIG）を使う", () => {
  assert.equal(adminConfig({ K_SERVICE: "backend", FIREBASE_CONFIG: '{"projectId":"deployed","storageBucket":""}' }).projectId, "deployed");
  assert.equal(adminConfig({ FIREBASE_PROJECT_ID: "explicit", FIREBASE_CONFIG: '{"projectId":"deployed"}' }).projectId, "explicit", "指定があればそちら");
  assert.throws(() => adminConfig({ FIREBASE_CONFIG: "{壊れた" }));
});
