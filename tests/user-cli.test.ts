import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { collectNewUser } from "../scripts/lib/user-cli";
import { deleteLoginUser } from "../scripts/lib/delete-user";

test("対話形式では入力を検証し、パスワードを確認してから作成内容を返す", async () => {
  const secret = "interactive-test-secret";
  const answers = ["invalid", "user@example.com", "9", "2", "abc", secret, "different-secret", secret, secret];
  const prompts: { text: string; hidden?: boolean }[] = [], messages: string[] = [];
  const result = await collectNewUser({}, {
    async ask(text, hidden) { prompts.push({ text, hidden }); const answer = answers.shift(); assert.notEqual(answer, undefined); return answer!; },
    log(text) { messages.push(text); },
  });
  assert.deepEqual(result, { email: "user@example.com", role: "cashier", password: secret });
  assert.equal(answers.length, 0);
  assert.ok(prompts.filter(p => p.text.includes("パスワード")).every(p => p.hidden));
  assert.ok(messages.some(message => message.includes("一致しません")));
  assert.ok(!messages.join("\n").includes(secret));
});
test("指定済みの作成内容は対話で聞き直さない", async () => {
  const input = { email: "user@example.com", role: "monitor" as const, password: "test-password" };
  assert.deepEqual(await collectNewUser(input, { async ask() { throw new Error("質問しない"); }, log() {} }), input);
});
test("削除は対象UIDと一致する確認文字列がある場合だけ実行する", async () => {
  const deleted: string[] = [];
  const auth = { async deleteUser(uid: string) { deleted.push(uid); } };
  for (const confirmation of ["", "yes", "DELETE other-user", "delete user-1"]) {
    await assert.rejects(deleteLoginUser(auth, "user-1", confirmation), /削除していません/);
  }
  assert.deepEqual(deleted, []);
  await deleteLoginUser(auth, "user-1", "DELETE user-1");
  assert.deepEqual(deleted, ["user-1"]);
});
test("削除の失敗を成功と表示しない", async () => {
  await assert.rejects(deleteLoginUser({ async deleteUser() { throw new Error("not-found"); } }, "user-1", "DELETE user-1"), /not-found/);
});
test("delete-userのhelpは認証なしで表示し、emailとuidの同時指定を拒否する", () => {
  const run = (...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", "scripts/delete-user.ts", ...args], { cwd: process.cwd(), encoding: "utf8" });
  const help = run("--help"); assert.equal(help.status, 0, help.stderr); assert.match(help.stdout, /DELETE/);
  const both = run("--email", "user@example.com", "--uid", "user-1"); assert.equal(both.status, 1); assert.match(both.stderr, /どちらか一方/);
  const unconfirmed = run("--project", "test-project", "--email", "user@example.com");
  assert.equal(unconfirmed.status, 1); assert.match(unconfirmed.stderr, /--confirm/);
});
