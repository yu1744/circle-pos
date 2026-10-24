import { z } from "zod";

/**
 * 操作ログに残す操作。お金・訂正・レジ・担当者・商品にかかわる重要な操作を記録する。
 * 注文の受付・調理完了・受け渡しは件数が多い通常の流れなので記録しない。
 */
export const AUDIT_ACTIONS = {
  "payment.cash": "現金会計",
  "payment.square-start": "Square決済を開始",
  "payment.square-relay": "Square決済をスマホへ送る",
  "payment.square-complete": "Square決済を確定",
  "payment.square-no-charge": "Square決済なしで未会計に戻す",
  "payment.square-manual": "Square決済を手動で確定（アプリで直接決済）",
  "order.discount": "割引",
  "order.edit": "注文の編集",
  "order.refund": "会計取消（現金返金）",
  "order.cancel": "注文キャンセル",
  "order.undo-ready": "調理待ちに戻す",
  "order.receipt": "領収書の発行",
  "order.receipt-manual": "領収書の発行（金額を入力）",
  "order.sale-receipt": "レシートの印刷",
  "order.ticket-reprint": "番号札の再印刷",
  "register.open": "レジ開け",
  "register.pay-in": "入金",
  "register.pay-out": "出金",
  "register.check": "点検",
  "register.close": "精算",
  "staff.create": "担当者の登録",
  "staff.update": "担当者の変更",
  "staff.pin-overwrite": "パスの上書き（責任者）",
  "staff.pin-change": "パスの変更（本人）",
  "staff.delete": "担当者の削除",
  "staff.sign-in": "担当者の切り替え",
  "staff.sign-in-failed": "切り替えの失敗",
  "staff.locked": "切り替えのロック",
  "staff.terminal-unlock": "お客様用の端末で従業員を確認",
  "staff.badge-issue": "担当者カード（QR）の発行",
  "product.save": "商品の登録・変更",
  "product.stock": "残数の変更",
  "product.image": "商品画像の変更",
  "settings.recommendations": "おすすめ設定の変更",
  "settings.devices": "機器設定の変更",
  "settings.store": "店舗の情報の変更",
  "settings.store-logo": "店舗ロゴの変更",
  "settings.permissions": "権限の変更",
  "coupon.lottery-settings": "注文時抽選の設定",
  "coupon.lottery-win": "注文時抽選の当選",
  "coupon.gift-redeem": "無料商品券を使用",
  "coupon.issue": "クーポンの発行",
  "coupon.apply": "クーポンの使用",
  "coupon.reprint": "クーポンの再印刷",
  "coupon.campaign": "購入時のクーポン発券の設定",
  "coupon.campaign-issue": "購入時のクーポン発券",
} as const;
export type AuditAction = keyof typeof AUDIT_ACTIONS;
export const AUDIT_GROUPS: { label: string; prefix: string }[] = [
  { label: "会計", prefix: "payment." }, { label: "注文", prefix: "order." }, { label: "レジ", prefix: "register." },
  { label: "担当者", prefix: "staff." }, { label: "商品", prefix: "product." },
  { label: "クーポン", prefix: "coupon." }, { label: "設定", prefix: "settings." },
];
export type AuditEntry = {
  id: string; at: number; action: AuditAction; uid: string;
  staffId?: string | null; staffName?: string | null;
  target?: { type: string; id: string; label?: string } | null;
  details?: Record<string, string | number | boolean | null>;
};
export const auditQuerySchema = z.object({
  staffToken: z.string(),
  from: z.iso.date(), to: z.iso.date(),
  group: z.enum(["", ...AUDIT_GROUPS.map(g => g.prefix)] as [string, ...string[]]).default(""),
}).refine(v => v.from <= v.to, { message: "開始日と終了日を確認してください。" });
