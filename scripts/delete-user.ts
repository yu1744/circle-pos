import { parseArgs } from "node:util";
import { cert, deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { UserSetupError } from "./lib/create-user";
import { deleteLoginUser } from "./lib/delete-user";
import { hasTerminal, prompt, readTarget } from "./lib/user-cli";

async function main() {
  let values;
  try {
    ({ values } = parseArgs({ options: {
      project: { type: "string" }, "service-account": { type: "string" },
      email: { type: "string" }, uid: { type: "string" }, confirm: { type: "string" }, help: { type: "boolean", short: "h" },
    }, allowPositionals: false }));
  } catch { throw new UserSetupError("引数を確認してください。npm run delete-user -- --help で使い方を表示します。"); }
  if (values.help) {
    console.log(`Firebaseログインユーザーの削除\n\nnpm run delete-user（対話形式）\nnpm run delete-user -- --project PROJECT_ID --email user@example.com [--service-account PATH]\nメールの代わりに --uid UID も指定できます。両方の同時指定はできません。\n対象のUID・メール・権限を表示した後、「DELETE 対象UID」の入力で削除します。\n自動化する場合は --confirm 'DELETE 対象UID' を明示してください。\nFirebase Authenticationのユーザーだけを削除し、担当者・注文・売上は削除しません。`);
    return;
  }
  if (values.email && values.uid) throw new UserSetupError("--email と --uid はどちらか一方を指定してください。");
  const interactive = hasTerminal();
  if (!interactive && !values.confirm) throw new UserSetupError("非対話実行では --confirm 'DELETE 対象UID' が必要です。削除は行っていません。");
  const { projectId, key } = await readTarget({ project: values.project, serviceAccount: values["service-account"] }, interactive);
  const email = values.email || (!values.uid && interactive ? (await prompt("削除するユーザーのメールアドレス: ")).trim() : undefined);
  if (!email && !values.uid) throw new UserSetupError("--email または --uid を指定してください。");
  const app = initializeApp({ projectId, credential: cert(key) });
  try {
    const auth = getAuth(app);
    const user = values.uid ? await auth.getUser(values.uid) : await auth.getUserByEmail(email!);
    console.log(`削除対象: project=${projectId}\nUID: ${user.uid}\nemail: ${user.email ?? "未設定"}\nrole: ${user.customClaims?.role ?? "未設定"}\nFirebase Authenticationのログインユーザーだけを削除します。この操作は元に戻せません。`);
    const confirmation = values.confirm ?? await prompt(`削除するには DELETE ${user.uid} と入力（それ以外は中止）: `);
    await deleteLoginUser(auth, user.uid, confirmation);
    console.log(`削除しました。UID: ${user.uid}`);
  } finally { await deleteApp(app); }
}
main().catch(error => {
  const code = error && typeof error.code === "string" && /^auth\/[a-z-]+$/.test(error.code) ? error.code : "";
  console.error(error instanceof UserSetupError ? error.message : code === "auth/user-not-found" ? "対象ユーザーは見つかりません。削除は行っていません。" : `ユーザー削除処理が失敗しました${code ? `（${code}）` : ""}。Firebase Consoleで状態を確認してください。`);
  process.exitCode = 1;
});
