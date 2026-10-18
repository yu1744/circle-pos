export function adminConfig(env: Record<string, string | undefined>) {
  const mode = env.FIREBASE_ADMIN_AUTH_MODE;
  if (mode && mode !== "adc" && mode !== "service-account") {
    throw new Error("FIREBASE_ADMIN_AUTH_MODE は adc または service-account を指定してください。");
  }
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID を設定してください。");
  // Cloud Run supplies K_SERVICE; never fall back to a local key there.
  const useAdc = Boolean(env.K_SERVICE) || mode === "adc";
  return { projectId, useAdc, keyPath: useAdc ? null : env.FIREBASE_SERVICE_ACCOUNT_PATH || "service-account.local.json" };
}
