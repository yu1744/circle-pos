import type { Metadata, Viewport } from "next";
import { THEME_COLOR, manifestUrl } from "@/lib/pwa";
import { BIZ_UDPGothic } from "next/font/google";
import { SessionProvider } from "@/components/session";
import "./globals.css";
export const metadata: Metadata = {
  title: "POS | オーダー＆決済", description: "注文・調理・呼出・会計システム", robots: { index: false, follow: false },
  // ホーム画面に追加して全画面で使う（PWA）。端末ごとの画面は、それぞれのページで自分のマニフェストに差し替える。
  manifest: manifestUrl("pos"),
  appleWebApp: { capable: true, title: "POS", statusBarStyle: "black" },
};
export const viewport: Viewport = { themeColor: THEME_COLOR, viewportFit: "cover" };
/** 数字と金額を読み間違えにくいユニバーサルデザイン書体。ビルド時に取り込むので、会場がオフラインでも表示できる。 */
const ui = BIZ_UDPGothic({ weight: ["400", "700"], preload: false, display: "swap", variable: "--font-ui" });
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="ja" className={ui.variable}><body><SessionProvider>{children}</SessionProvider></body></html>;
}
