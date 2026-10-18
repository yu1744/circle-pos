import type { Metadata } from "next";
import { SessionProvider } from "@/components/session";
import "./globals.css";
export const metadata: Metadata = { title: "KRC FESTIVAL | オーダー＆決済", description: "4A 学園祭の注文・調理・呼出・会計システム", robots: { index: false, follow: false } };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="ja"><body><SessionProvider>{children}</SessionProvider></body></html>;
}
