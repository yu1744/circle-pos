import type { TerminalRole } from "@/types/order";

/**
 * 受付・会計アカウントの画面のまとまり（機能ごと）。まとまりは端末メニュー（/）のカードで選び、
 * 画面上部のタブには今のまとまりの画面だけを並べる（タブを1行に収め、まとまりの段で縦の領域を使わないため）。
 * 毎日の営業で使うもの（受付・会計）・商品と販促・管理・設定に分ける。
 */
export type ScreenGroup = "sales" | "products" | "admin" | "settings";
export const CASHIER_GROUPS: { key: ScreenGroup; label: string }[] = [
  { key: "sales", label: "受付・会計" },
  { key: "products", label: "商品・販促" },
  { key: "admin", label: "管理" },
  { key: "settings", label: "設定" },
];

/**
 * 画面の一覧。端末メニュー（/）・受付・会計のタブ・操作マニュアルで同じ名前と順番を使う。
 * 受付・会計アカウントの画面は group でまとまりに分け、同じまとまりの画面を続けて並べる（タブとマニュアルはこの順番）。
 */
export type Screen = { href: string; label: string; text: string; role: TerminalRole; group: ScreenGroup | "terminal"; device: string };
export const CASHIER_SCREENS: Screen[] = [
  { href: "/cashier", label: "受付・会計", text: "呼出番号から注文を選び、現金／Squareで会計して手渡し", role: "cashier", group: "sales", device: "受付・会計アカウント" },
  { href: "/receipts", label: "領収書", text: "注文から、または金額を入力して領収書を発行（縦・横型）", role: "cashier", group: "sales", device: "受付・会計アカウント" },
  { href: "/register", label: "レジ点検・精算", text: "レジ開け・入出金・点検・精算（レジ締め）", role: "cashier", group: "sales", device: "受付・会計アカウント" },
  { href: "/menu", label: "メニュー管理", text: "商品・価格・カテゴリ・販売状態・残数の編集", role: "cashier", group: "products", device: "受付・会計アカウント" },
  { href: "/coupons", label: "クーポン", text: "割引クーポンの発行（QR付きの券を印刷）と使用状況", role: "cashier", group: "products", device: "受付・会計アカウント" },
  { href: "/sales", label: "売上管理", text: "日別・商品別集計・CSV出力", role: "cashier", group: "admin", device: "受付・会計アカウント" },
  { href: "/staff", label: "担当者管理", text: "会計・レジ操作を記録する担当者の登録", role: "cashier", group: "admin", device: "受付・会計アカウント" },
  { href: "/permissions", label: "権限", text: "責任者だけの操作と、担当者ならだれでもできる操作の切り替え（責任者）", role: "cashier", group: "admin", device: "受付・会計アカウント" },
  { href: "/audit", label: "操作ログ", text: "会計・取消・レジ・担当者・設定の重要な操作の記録（責任者）", role: "cashier", group: "admin", device: "受付・会計アカウント" },
  { href: "/surveys", label: "アンケート", text: "お客様のアンケート回答と満足度を確認（責任者）", role: "cashier", group: "admin", device: "受付・会計アカウント" },
  { href: "/store", label: "店舗情報", text: "レシートに印字する店名・住所・ロゴの登録と、レシートの見本", role: "cashier", group: "settings", device: "受付・会計アカウント" },
  { href: "/devices", label: "機器設定", text: "レシートプリンタ・QRリーダーの接続確認とオン／オフ", role: "cashier", group: "settings", device: "受付・会計アカウント" },
];
export const TERMINAL_SCREENS: Screen[] = [
  { href: "/kiosk", label: "セルフ注文", text: "商品選択・注文受付・呼出番号の発行", role: "kiosk", group: "terminal", device: "お客様用タブレット" },
  { href: "/kitchen", label: "調理管理", text: "注文の確認・調理完了・調理待ちへ戻す", role: "kitchen", group: "terminal", device: "厨房端末" },
  { href: "/pay", label: "決済待機", text: "PC の受付・会計から送られた Square 決済を、スマホでワンタップで始める", role: "payment", group: "terminal", device: "Square 決済用のスマホ" },
  { href: "/customer-display", label: "お客様表示", text: "受付・会計で選んだ注文の合計金額・お預かり・お釣りを、お客様に向けたスマホに横向きで表示", role: "customerDisplay", group: "terminal", device: "お客様に向けて置くスマホ・タブレット" },
  { href: "/monitor", label: "呼出表示", text: "受取待ち番号の表示・お知らせ音", role: "monitor", group: "terminal", device: "店頭モニター" },
];

/** まとまりの中の画面（タブの2段目に並べる）。 */
export const screensOf = (group: ScreenGroup) => CASHIER_SCREENS.filter(s => s.group === group);
/** 今の画面のまとまり。受付・会計の画面でない（コールバックなど）ときは、最初のまとまり（営業）として扱う。 */
export function groupOf(path: string): ScreenGroup {
  const group = CASHIER_SCREENS.find(s => s.href === path)?.group;
  return group && group !== "terminal" ? group : CASHIER_GROUPS[0].key;
}
