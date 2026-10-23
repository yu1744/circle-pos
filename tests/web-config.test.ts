import { test } from "node:test";
import assert from "node:assert/strict";
import { firebaseWebEnv } from "../src/lib/firebase/web-config";

const deployed = JSON.stringify({ apiKey: "key-deployed", appId: "1:2:web:3", authDomain: "deployed.firebaseapp.com", projectId: "deployed", storageBucket: "deployed.app", messagingSenderId: "2" });

test("App Hosting では、デプロイ先のプロジェクトの Web アプリの設定から4つだけを画面に渡す", () => {
  assert.deepEqual(firebaseWebEnv({ FIREBASE_WEBAPP_CONFIG: deployed }), {
    NEXT_PUBLIC_FIREBASE_API_KEY: "key-deployed", NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "deployed.firebaseapp.com",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "deployed", NEXT_PUBLIC_FIREBASE_APP_ID: "1:2:web:3",
  });
});
test("自分で設定した値（.env.local など）があればそれだけを使い、デプロイ先の値と混ぜない", () => {
  assert.deepEqual(firebaseWebEnv({ NEXT_PUBLIC_FIREBASE_PROJECT_ID: "local", FIREBASE_WEBAPP_CONFIG: deployed }), { NEXT_PUBLIC_FIREBASE_PROJECT_ID: "local" });
});
test("設定がない・壊れているときは何も渡さない（画面に設定の案内を出す）", () => {
  assert.deepEqual(firebaseWebEnv({}), {});
  assert.deepEqual(firebaseWebEnv({ FIREBASE_WEBAPP_CONFIG: "{壊れた" }), {});
  assert.deepEqual(firebaseWebEnv({ FIREBASE_WEBAPP_CONFIG: "null" }), {});
});
