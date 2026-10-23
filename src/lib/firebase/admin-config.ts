export function adminConfig(env: Record<string, string | undefined>) {
  const mode = env.FIREBASE_ADMIN_AUTH_MODE;
  if (mode && mode !== "adc" && mode !== "service-account") {
    throw new Error("FIREBASE_ADMIN_AUTH_MODE は adc または service-account を指定してください。");
  }
  // App Hosting では、設定がなければデプロイ先のプロジェクト（App Hosting が渡す FIREBASE_CONFIG）を使う。
  const projectId = env.FIREBASE_PROJECT_ID || projectIdOf(env.FIREBASE_CONFIG);
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID を設定してください。");
  // Cloud Run supplies K_SERVICE; never fall back to a local key there.
  const useAdc = Boolean(env.K_SERVICE) || mode === "adc";
  return { projectId, useAdc, keyPath: useAdc ? null : env.FIREBASE_SERVICE_ACCOUNT_PATH || "service-account.local.json" };
}

function projectIdOf(firebaseConfig: string | undefined) {
  try { const projectId = JSON.parse(firebaseConfig ?? "{}")?.projectId; return typeof projectId === "string" ? projectId : ""; } catch { return ""; }
}
