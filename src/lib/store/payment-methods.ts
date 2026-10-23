/** 番号札に表示するアクセプタンスマーク。決済処理の有効化設定とは独立。 */
export const PAYMENT_METHODS = [
  ["visa", "Visa"], ["mastercard", "Mastercard"], ["amex", "American Express"],
  ["jcb", "JCB"], ["diners", "Diners Club"], ["discover", "Discover"],
  ["quicpay", "QUICPay"], ["id", "iD"], ["applepay", "Apple Pay"],
  ["suica", "Suica"], ["pasmo", "PASMO"], ["kitaca", "Kitaca"],
  ["toica", "TOICA"], ["manaca", "manaca"], ["icoca", "ICOCA"],
  ["sugoca", "SUGOCA"], ["nimoca", "nimoca"], ["hayakaken", "はやかけん"],
] as const;
export type PaymentMethod = typeof PAYMENT_METHODS[number][0];
export const DEFAULT_PAYMENT_METHODS: PaymentMethod[] = PAYMENT_METHODS.map(([id]) => id);
