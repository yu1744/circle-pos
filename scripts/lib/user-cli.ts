import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Writable } from "node:stream";
import { createInterface } from "node:readline";
import { loginUserSchema, UserSetupError, type LoginUserInput } from "./create-user";

export const hasTerminal = () => !!(process.stdin.isTTY && process.stdout.isTTY);
export async function prompt(question: string, hidden = false): Promise<string> {
  if (!hasTerminal()) throw new UserSetupError("対話入力できません。必要な引数を指定してください（--help）。");
  const output = hidden ? new Writable({ write(_chunk, _encoding, callback) { callback(); } }) : process.stdout;
  const readline = createInterface({ input: process.stdin, output, terminal: true });
  if (hidden) process.stdout.write(question);
  try {
    return await new Promise<string>((resolve, reject) => {
      readline.once("SIGINT", () => reject(new UserSetupError("操作を中止しました。")));
      readline.once("close", () => reject(new UserSetupError("入力が終了したため中止しました。")));
      readline.question(hidden ? "" : question, resolve);
    });
  } finally { readline.close(); if (hidden) process.stdout.write("\n"); }
}

export async function readTarget(options: { project?: string; serviceAccount?: string }, interactive: boolean) {
  let projectId = options.project;
  while (!projectId || !/^[a-z0-9][a-z0-9-]*$/.test(projectId)) {
    if (!interactive) throw new UserSetupError("--project に対象のFirebaseプロジェクトIDを指定してください。");
    projectId = (await prompt("FirebaseプロジェクトID: ")).trim();
  }
  const fallback = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "service-account.local.json";
  let keyPath = options.serviceAccount;
  if (!keyPath && interactive) keyPath = (await prompt(`サービスアカウントJSONのパス [${fallback}]: `)).trim() || fallback;
  keyPath ||= fallback;
  for (;;) {
    let key;
    try { key = JSON.parse(await readFile(resolve(keyPath), "utf8")); }
    catch {
      if (!interactive) throw new UserSetupError("サービスアカウントJSONを読み込めません。--service-account を確認してください。");
      console.log("JSONを読み込めません。ファイルの場所を確認してください。");
      keyPath = (await prompt("サービスアカウントJSONのパス: ")).trim(); continue;
    }
    if (key?.project_id === projectId) return { projectId, key };
    if (!interactive) throw new UserSetupError("--project とサービスアカウントJSONの project_id が一致しません。何も変更していません。");
    console.log("指定したプロジェクトとJSONの project_id が一致しません。対象プロジェクトの鍵を指定してください。");
    keyPath = (await prompt("サービスアカウントJSONのパス: ")).trim();
  }
}

type Questions = { ask: (text: string, hidden?: boolean) => Promise<string>; log: (text: string) => void };
/** 対話部分はFirebaseに接続せず検証できるようにする。 */
export async function collectNewUser(initial: Partial<LoginUserInput>, io: Questions = { ask: prompt, log: console.log }): Promise<LoginUserInput> {
  let { email, role, password } = initial;
  while (!loginUserSchema.shape.email.safeParse(email).success) {
    email = (await io.ask("メールアドレス: ")).trim();
    if (!loginUserSchema.shape.email.safeParse(email).success) io.log("メールアドレスを確認してください。");
  }
  const roles = ["admin", "cashier", "kiosk", "kitchen", "monitor", "customerDisplay", "payment"] as const;
  while (!loginUserSchema.shape.role.safeParse(role).success) {
    const answer = (await io.ask("権限 [1:admin / 2:cashier / 3:kiosk / 4:kitchen / 5:monitor / 6:customerDisplay / 7:payment]: ")).trim();
    const parsed = loginUserSchema.shape.role.safeParse(/^\d$/.test(answer) ? roles[Number(answer) - 1] : answer);
    role = parsed.success ? parsed.data : undefined;
    if (!role) io.log("1〜5、または権限名を入力してください。");
  }
  if (password === undefined) for (;;) {
    const entered = await io.ask("パスワード（非表示・6〜128文字）: ", true);
    if (!loginUserSchema.shape.password.safeParse(entered).success) { io.log("パスワードは6〜128文字で入力してください。"); continue; }
    const repeated = await io.ask("パスワード（確認・非表示）: ", true);
    if (entered !== repeated) { io.log("パスワードが一致しません。もう一度入力してください。"); continue; }
    password = entered; break;
  }
  const result = loginUserSchema.safeParse({ email, role, password });
  if (!result.success) throw new UserSetupError("入力内容を確認してください。パスワードは6〜128文字です。");
  return result.data;
}
