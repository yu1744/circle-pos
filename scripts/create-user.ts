import { parseArgs } from "node:util";
import { cert, deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { createLoginUser, loginUserSchema, UserSetupError } from "./lib/create-user";
import { collectNewUser, hasTerminal, prompt, readTarget } from "./lib/user-cli";

const HELP = `Firebaseログインユーザーを新規作成し、端末権限を付与します。

npm run create-user（引数なしで対話形式）
npm run create-user -- --project YOUR_PROJECT_ID --email admin@example.com --role admin
  [--service-account ./service-account.local.json] [--password PASSWORD | --password-stdin]

role: admin | cashier | kiosk | kitchen | monitor | customerDisplay | payment（対話形式では番号でも選択可）
パスワード未指定時は非表示で入力します。--password はシェル履歴に残るため、非表示入力を推奨します。
--password-stdin は標準入力をEOFまで読み、末尾の改行1つだけを除きます。
非対話実行では --project は必須です。.env.localやfirebase useの接続先は自動では使いません。
秘密鍵のパスは --service-account、FIREBASE_SERVICE_ACCOUNT_PATH、既定ファイルの順に選びます。
既存ユーザーの変更や、アプリ内の担当者登録は行いません。`;

async function main() {
  let values;
  try {
    ({ values } = parseArgs({ options: {
      project: { type: "string" }, email: { type: "string" }, role: { type: "string" },
      password: { type: "string" }, "password-stdin": { type: "boolean" },
      "service-account": { type: "string" }, help: { type: "boolean", short: "h" },
    }, allowPositionals: false }));
  } catch { throw new UserSetupError("引数を確認してください。npm run create-user -- --help で使い方を表示します。"); }
  if (values.help) { console.log(HELP); return; }
  const wizard = hasTerminal() && !values["password-stdin"] && (!values.project || !values.email || !values.role);
  if (values.password !== undefined && values["password-stdin"]) throw new UserSetupError("--password と --password-stdin は同時に指定できません。");
  if (!wizard && !values.project) throw new UserSetupError("--project に対象のFirebaseプロジェクトIDを指定してください。");
  if (!wizard && !loginUserSchema.omit({ password: true }).safeParse({ email: values.email, role: values.role }).success) throw new UserSetupError("--email と --role を正しく指定してください。");
  const { projectId, key } = await readTarget({ project: values.project, serviceAccount: values["service-account"] }, wizard);
  let password = values.password;
  if (values["password-stdin"]) {
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const chunk of process.stdin) {
      const bytes = Buffer.from(chunk); length += bytes.length;
      if (length > 4096) throw new UserSetupError("パスワードの入力が長すぎます。");
      chunks.push(bytes);
    }
    password = Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
  }
  const answers = wizard ? await collectNewUser({ email: values.email, role: loginUserSchema.shape.role.safeParse(values.role).data, password }) : { email: values.email, role: values.role, password: password ?? await prompt("パスワード（非表示）: ", true) };
  const input = loginUserSchema.safeParse(answers);
  if (!input.success) throw new UserSetupError("パスワードは6〜128文字で指定してください。");
  console.log(`作成先: ${projectId} / email: ${input.data.email} / role: ${input.data.role}`);
  if (wizard && !/^(y|yes)$/i.test((await prompt("この内容でユーザーを作成しますか？ [y/N]: ")).trim())) {
    console.log("作成を中止しました。ユーザーは作成していません。"); return;
  }
  const app = initializeApp({ projectId, credential: cert(key) });
  try {
    const uid = await createLoginUser(getAuth(app), input.data);
    console.log(`作成しました。UID: ${uid} / role: ${input.data.role}`);
    console.log("メール/パスワード認証を有効にした対象アプリでログインしてください。担当者はアプリの担当者管理から別途登録します。");
  } finally { await deleteApp(app); }
}

main().catch(error => {
  // SDKの生の例外・入力値・秘密鍵・パスワードは出力しない。
  const code = error && typeof error.code === "string" && /^auth\/[a-z-]+$/.test(error.code) ? error.code : "";
  console.error(error instanceof UserSetupError ? error.message : code === "auth/email-already-exists" ? "このメールアドレスは登録済みです。既存ユーザーは変更していません。" : `ユーザーを作成できませんでした${code ? `（${code}）` : ""}。Firebaseの設定・認証情報を確認してください。`);
  process.exitCode = 1;
});
