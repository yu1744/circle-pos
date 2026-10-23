import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createLoginUser, type UserCreator } from "../scripts/lib/create-user";

const input = { email: "admin@example.com", password: "test-only-pass", role: "admin" as const };
function fakeAuth(fail?: "create" | "claims" | "enable") {
  const calls: string[] = [];
  const auth: UserCreator = {
    async createUser(value) {
      calls.push("create"); assert.equal(value.disabled, true);
      assert.equal(value.email, input.email); assert.equal(value.password, input.password);
      if (fail === "create") throw Object.assign(new Error("duplicate"), { code: "auth/email-already-exists" });
      return { uid: "test-uid" };
    },
    async setCustomUserClaims(uid, claims) {
      calls.push("claims"); assert.equal(uid, "test-uid"); assert.deepEqual(claims, { role: "admin" });
      if (fail === "claims") throw new Error("private server message");
    },
    async updateUser(uid, value) {
      calls.push("enable"); assert.equal(uid, "test-uid"); assert.equal(value.disabled, false);
      if (fail === "enable") throw new Error("private server message");
    },
  };
  return { auth, calls };
}
test("初期ユーザーは無効で作成し、role設定後に有効化する", async () => {
  const { auth, calls } = fakeAuth();
  assert.equal(await createLoginUser(auth, input), "test-uid");
  assert.deepEqual(calls, ["create", "claims", "enable"]);
});
test("登録済みメールは変更せず、role設定失敗時は有効化しない", async () => {
  for (const failure of ["create", "claims", "enable"] as const) {
    const { auth, calls } = fakeAuth(failure);
    await assert.rejects(createLoginUser(auth, input), failure === "create" ? /duplicate/ : /UID test-uid/);
    assert.deepEqual(calls, failure === "create" ? ["create"] : failure === "claims" ? ["create", "claims"] : ["create", "claims", "enable"]);
  }
});
test("入力が不正ならAPIを呼ばず、エラーにパスワードを含めない", async () => {
  const { auth, calls } = fakeAuth();
  await assert.rejects(createLoginUser(auth, { ...input, email: "invalid" }), error => {
    assert.ok(error instanceof Error); assert.ok(!error.message.includes(input.password)); return true;
  });
  assert.deepEqual(calls, []);
});
const cli = (...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", "scripts/create-user.ts", ...args], { cwd: process.cwd(), encoding: "utf8", env: { ...process.env, FIREBASE_AUTH_EMULATOR_HOST: "" } });
test("CLIのhelpは認証情報なしで使え、対象プロジェクトの省略は拒否する", () => {
  const help = cli("--help"); assert.equal(help.status, 0, help.stderr); assert.match(help.stdout, /--password-stdin/);
  const missing = cli("--email", input.email, "--role", "admin");
  assert.equal(missing.status, 1); assert.match(missing.stderr, /--project/);
});
test("CLIは秘密鍵と対象プロジェクトが違う場合に作成を拒否する", () => {
  const tempRoot = resolve(process.cwd(), ".test-tmp"); mkdirSync(tempRoot, { recursive: true });
  const dir = mkdtempSync(resolve(tempRoot, "create-user-"));
  const key = resolve(dir, "service-account.test.json"); writeFileSync(key, JSON.stringify({ project_id: "project-a" }));
  const result = cli("--project", "project-b", "--service-account", key, "--email", input.email, "--role", "admin", "--password", input.password);
  assert.equal(result.status, 1); assert.match(result.stderr, /一致しません/);
  assert.ok(!`${result.stdout}${result.stderr}`.includes(input.password));
  const shortPassword = spawnSync(process.execPath, ["--import", "tsx", "scripts/create-user.ts", "--project", "project-a", "--service-account", key, "--email", input.email, "--role", "cashier", "--password-stdin"], { cwd: process.cwd(), encoding: "utf8", input: "abc\n" });
  assert.equal(shortPassword.status, 1); assert.match(shortPassword.stderr, /6〜128文字/);
  assert.ok(!`${shortPassword.stdout}${shortPassword.stderr}`.includes("abc"));
});
