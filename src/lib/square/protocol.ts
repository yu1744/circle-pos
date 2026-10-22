import { z } from "zod";

/** PC からスマホの「決済待機」画面へ送った依頼を待つ時間。これを過ぎた依頼は始められない。 */
export const RELAY_WAIT_MS = 5 * 60_000;
/** この端末で Square POS アプリを開けるか（iPhone・iPad・Android）。PC などでは null。 */
export function squarePlatform(): "ios" | "android" | null {
  if (typeof navigator === "undefined") return null;
  const ua = navigator.userAgent;
  return /Android/i.test(ua) ? "android" : /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "ios" : null;
}
/** Square から戻ってきたあとに開く画面（スマホの決済待機画面から始めたとき）を覚える場所。 */
export const SQUARE_RETURN_KEY = "krc-square-return";

export type Launch = { amount: number; applicationId: string; locationId: string; callbackUrl: string; state: string; note: string };
export function squareUrl(platform: "ios" | "android", value: Launch) {
  if (platform === "ios") return "square-commerce-v1://payment/create?data=" + encodeURIComponent(JSON.stringify({
    amount_money: { amount: value.amount, currency_code: "JPY" },
    callback_url: value.callbackUrl, client_id: value.applicationId, location_id: value.locationId,
    version: "1.3", state: value.state, notes: value.note,
    options: { supported_tender_types: ["CREDIT_CARD"], auto_return: true, clear_default_fees: true },
  }));
  const fields: Record<string, string | number> = {
    action: "com.squareup.pos.action.CHARGE", package: "com.squareup",
    "S.browser_fallback_url": value.callbackUrl + "?unavailable=1",
    "S.com.squareup.pos.WEB_CALLBACK_URI": value.callbackUrl,
    "S.com.squareup.pos.CLIENT_ID": value.applicationId,
    "S.com.squareup.pos.LOCATION_ID": value.locationId,
    "S.com.squareup.pos.API_VERSION": "v2.0",
    "i.com.squareup.pos.TOTAL_AMOUNT": value.amount,
    "S.com.squareup.pos.CURRENCY_CODE": "JPY",
    "S.com.squareup.pos.TENDER_TYPES": "com.squareup.pos.TENDER_CARD",
    "S.com.squareup.pos.REQUEST_METADATA": value.state,
    "S.com.squareup.pos.NOTE": value.note,
    "l.com.squareup.pos.AUTO_RETURN_TIMEOUT_MS": 3200,
  };
  return "intent:#Intent;" + Object.entries(fields).map(([key, val]) => `${key}=${encodeURIComponent(String(val))};`).join("") + "end";
}
export const callbackSchema = z.object({
  state: z.string().min(1).max(400), transactionId: z.string().regex(/^[a-zA-Z0-9_-]{1,192}$/).optional(),
  errorCode: z.string().max(120).optional(),
});
export function parseCallback(params: URLSearchParams) {
  if (params.has("data")) {
    const data = z.object({ state: z.string(), transaction_id: z.string().optional(), error_code: z.string().optional() }).parse(JSON.parse(params.get("data")!));
    return callbackSchema.parse({ state: data.state, transactionId: data.transaction_id, errorCode: data.error_code });
  }
  return callbackSchema.parse({ state: params.get("com.squareup.pos.REQUEST_METADATA"),
    transactionId: params.get("com.squareup.pos.SERVER_TRANSACTION_ID") || undefined,
    errorCode: params.get("com.squareup.pos.ERROR_CODE") || undefined });
}

export type SquarePayment = {
  id: string; status: string; location_id: string; order_id: string; created_at: string;
  total_money: { amount: number; currency: string }; refunded_money?: { amount: number };
};
export function validatePayments(payments: SquarePayment[], expected: { amount: number; locationId: string; transactionId: string; createdAt: number }) {
  if (!payments.length || new Set(payments.map(p => p.id)).size !== payments.length) throw new Error("決済明細を確認できません。");
  for (const p of payments) {
    if (p.status !== "COMPLETED" || p.location_id !== expected.locationId || p.order_id !== expected.transactionId ||
      p.total_money?.currency !== "JPY" || !Number.isSafeInteger(p.total_money.amount) || p.total_money.amount <= 0 ||
      (p.refunded_money?.amount ?? 0) !== 0 || !Number.isFinite(Date.parse(p.created_at)) ||
      Date.parse(p.created_at) < expected.createdAt - 60_000) throw new Error("決済の店舗・状態・日時が一致しません。");
  }
  if (payments.reduce((sum, p) => sum + p.total_money.amount, 0) !== expected.amount) throw new Error("決済金額が注文と一致しません。");
}
