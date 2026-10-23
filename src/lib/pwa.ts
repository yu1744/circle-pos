/**
 * ホーム画面に追加して使うときの設定（PWA）。端末の用途ごとに別のアプリとして追加できるようにする。
 * 例：注文端末で /kiosk を開いて「ホーム画面に追加」すると、アイコンから直接セルフ注文が全画面で開く。
 * id と start_url は端末ごとに変える（同じだと、ブラウザが同じアプリとして扱ってしまう）。
 */
export type PwaApp = { key: string; name: string; shortName: string; startUrl: string; description: string; orientation: "any" | "landscape" };
export const PWA_APPS: PwaApp[] = [
  { key: "pos", name: "POS 端末メニュー", shortName: "POS", startUrl: "/", description: "画面一覧から端末の用途を選ぶ", orientation: "any" },
  { key: "kiosk", name: "セルフ注文", shortName: "セルフ注文", startUrl: "/kiosk", description: "お客様用タブレットの注文画面", orientation: "any" },
  { key: "kitchen", name: "調理管理", shortName: "調理管理", startUrl: "/kitchen", description: "厨房端末の伝票", orientation: "any" },
  { key: "monitor", name: "呼出表示", shortName: "呼出表示", startUrl: "/monitor", description: "店頭モニターの呼出番号", orientation: "landscape" },
  { key: "pay", name: "決済待機", shortName: "決済待機", startUrl: "/pay", description: "PC から送られた Square 決済をスマホで受ける", orientation: "any" },
  { key: "customer-display", name: "お客様表示", shortName: "お客様表示", startUrl: "/customer-display", description: "お客様に向けて置く会計の表示", orientation: "landscape" },
  { key: "cashier", name: "受付・会計", shortName: "受付・会計", startUrl: "/cashier", description: "受付・会計と管理の画面", orientation: "any" },
];
/** 上部バー（暖簾の藍）と同じ色。ステータスバーや起動画面に使う。 */
export const THEME_COLOR = "#163049";
export const BACKGROUND_COLOR = "#eef0ef";
export const manifestUrl = (key: string) => `/manifests/${key}`;

export function manifestOf(app: PwaApp) {
  return {
    id: app.startUrl, name: app.name, short_name: app.shortName, description: app.description,
    start_url: app.startUrl, scope: "/", display: "standalone", orientation: app.orientation, lang: "ja",
    theme_color: THEME_COLOR, background_color: BACKGROUND_COLOR,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // 番号札はアイコンの中央の8割（マスクされても欠けない範囲）に収めてあるので、そのままマスク用にも使う。
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
