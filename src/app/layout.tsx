import type { Metadata } from "next";
import { BIZ_UDPGothic } from "next/font/google";
import { SessionProvider } from "@/components/session";
import "./globals.css";
export const metadata: Metadata = { title: "POS | オーダー＆決済", description: "注文・調理・呼出・会計システム", robots: { index: false, follow: false } };
/** 数字と金額を読み間違えにくいユニバーサルデザイン書体。ビルド時に取り込むので、会場がオフラインでも表示できる。 */
const ui = BIZ_UDPGothic({ weight: ["400", "700"], preload: false, display: "swap", variable: "--font-ui" });
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="ja" className={ui.variable}><body><SessionProvider>{children}</SessionProvider></body></html>;
}
