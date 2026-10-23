/** 画面（Firebase JS SDK）が使う接続先の4つの値。どれもブラウザに配る公開の値で、秘密情報ではない。 */
const KEYS = { NEXT_PUBLIC_FIREBASE_API_KEY: "apiKey", NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "authDomain", NEXT_PUBLIC_FIREBASE_PROJECT_ID: "projectId", NEXT_PUBLIC_FIREBASE_APP_ID: "appId" } as const;
type WebEnv = Partial<Record<keyof typeof KEYS, string>>;

/**
 * ビルドのときに画面へ埋め込む接続先。NEXT_PUBLIC_FIREBASE_* を1つでも設定していれば（ローカルの .env.local など）それだけを使い、
 * なければ App Hosting がビルドに渡す FIREBASE_WEBAPP_CONFIG（デプロイ先のプロジェクトの Web アプリの設定）から4つだけを取り出す。
 * どのプロジェクトにデプロイしても、そのプロジェクトにつながるようにするため（2つのプロジェクトの値を混ぜない）。
 */
export function firebaseWebEnv(env: Record<string, string | undefined>): WebEnv {
  const names = Object.keys(KEYS) as (keyof typeof KEYS)[];
  if (names.some(name => env[name])) return Object.fromEntries(names.filter(name => env[name]).map(name => [name, env[name]!]));
  let config: Record<string, unknown> = {};
  try { config = JSON.parse(env.FIREBASE_WEBAPP_CONFIG ?? "{}") ?? {}; } catch { return {}; }
  return Object.fromEntries(names.map(name => [name, config[KEYS[name]]]).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""));
}
