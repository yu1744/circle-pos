import { parseArgs } from "node:util";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Writable } from "node:stream";
import { createInterface } from "node:readline";
import { cert, deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { createLoginUser, loginUserSchema, UserSetupError } from "./lib/create-user";

const HELP = `Firebaseログインユーザーを新規作成し、端末権限を付与します。

npm run create-user -- --project YOUR_PROJECT_ID --email admin@example.com --role admin
  [--service-account ./service-account.local.json] [--password PASSWORD | --password-stdin]

role: admin | cashier | kiosk | kitchen | monitor（必須）
パスワード未指定時は非表示で入力します。--password はシェル履歴に残るため、非表示入力を推奨します。
--password-stdin は標準入力をEOFまで読み、末尾の改行1つだけを除きます。
--project は必須です。.env.localやfirebase useの接続先は自動では使いません。
秘密鍵のパスは --service-account、FIREBASE_SERVICE_ACCOUNT_PATH、既定ファイルの順に選びます。
既存ユーザーの変更や、アプリ内の担当者登録は行いません。`;

async function hiddenPassword() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new UserSetupError("対話入力できません。--password-stdin を指定してください。");
  const silent = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
  const readline = createInterface({ input: process.stdin, output: silent, terminal: true });
  process.stdout.write("パスワード（非表示）: ");
  try {
    return await new Promise<string>((resolve, reject) => {
      readline.once("SIGINT", () => reject(new UserSetupError("作成を中止しました。")));
      readline.once("close", () => reject(new UserSetupError("入力が終了しました。ユーザーは作成していません。")));
      readline.question("", resolve);
    });
  } finally { readline.close(); process.stdout.write("\n"); }
}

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
  if (!values.project || !/^[a-z0-9][a-z0-9-]*$/.test(values.project)) throw new UserSetupError("--project に対象のFirebaseプロジェクトIDを指定してください。");
  if (values.password !== undefined && values["password-stdin"]) throw new UserSetupError("--password と --password-stdin は同時に指定できません。");
  // 対話前にもメールアドレス・roleを確認する（パスワードの値はエラーに含めない）。
  if (!loginUserSchema.omit({ password: true }).safeParse({ email: values.email, role: values.role }).success) throw new UserSetupError("--email と --role を正しく指定してください。");
  const keyPath = resolve(values["service-account"] || process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "service-account.local.json");
  let key;
  try { key = JSON.parse(await readFile(keyPath, "utf8")); }
  catch { throw new UserSetupError("サービスアカウントJSONを読み込めません。--service-account の指定を確認してください。"); }
  if (key?.project_id !== values.project) throw new UserSetupError("--project とサービスアカウントJSONの project_id が一致しません。何も作成していません。");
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
  password ??= await hiddenPassword();
  const input = loginUserSchema.safeParse({ email: values.email, role: values.role, password });
  if (!input.success) throw new UserSetupError("パスワードは6〜128文字で指定してください。");
  console.log(`作成先: ${values.project} / email: ${input.data.email} / role: ${input.data.role}`);
  const app = initializeApp({ projectId: values.project, credential: cert(key) });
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
