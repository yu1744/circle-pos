"use client";

import Link from "next/link";
import { Calculator, ChevronRight, ChefHat, UsersRound, CreditCard, Monitor, ShoppingBag, SlidersHorizontal, TrendingUp } from "lucide-react";
import { Shell } from "@/components/ui";
import { useSession } from "@/components/session";
import type { TerminalRole } from "@/types/order";
const terminals: { href: string; label: string; text: string; device: string; role: TerminalRole; icon: typeof CreditCard; primary?: boolean }[] = [
  { href: "/cashier", label: "レジ（受付・会計）", text: "呼出番号から注文を選び、現金／Squareで会計して手渡し", device: "受付・会計アカウント", role: "cashier", icon: CreditCard, primary: true },
  { href: "/register", label: "レジ点検・精算", text: "レジ開け・入出金・点検・精算（レジ締め）", device: "受付・会計アカウント", role: "cashier", icon: Calculator },
  { href: "/staff", label: "担当者管理", text: "会計・レジ操作を記録する担当者の登録", device: "受付・会計アカウント", role: "cashier", icon: UsersRound },
  { href: "/kiosk", label: "セルフ注文", text: "商品選択・注文受付・呼出番号の発行", device: "お客様用タブレット", role: "kiosk", icon: ShoppingBag },
  { href: "/kitchen", label: "調理管理", text: "注文の確認・調理完了・調理待ちへ戻す", device: "厨房端末", role: "kitchen", icon: ChefHat },
  { href: "/monitor", label: "呼出表示", text: "受取待ち番号の表示・音声案内", device: "店頭モニター", role: "monitor", icon: Monitor },
  { href: "/menu", label: "メニュー管理", text: "商品・価格・カテゴリ・販売状態の編集", device: "受付・会計アカウント", role: "cashier", icon: SlidersHorizontal },
  { href: "/sales", label: "売上管理", text: "日別・商品別集計・CSV出力", device: "受付・会計アカウント", role: "cashier", icon: TrendingUp },
];
export default function Home() {
  const session = useSession();
  // 未ログインの間はどの画面からでもログインできるため、ログイン済みのときだけ権限で絞る。
  const allowed = (role: TerminalRole) => !session.user || session.role === "admin" || session.role === role;
  return (
    <Shell manual="overview" title="端末メニュー" subtitle="端末の用途を選択">
      <div className="terminal-grid">
        {terminals.map(({ icon: Icon, ...terminal }) => {
          const body = <>
            <span className="terminal-card-icon"><Icon size={26} strokeWidth={1.7}/></span>
            <h2>{terminal.label}</h2>
            <p>{terminal.text}</p>
          </>;
          if (!allowed(terminal.role)) return (
            <div className="terminal-card disabled" key={terminal.href} aria-disabled="true">
              {body}
              <span className="terminal-card-foot"><small>この端末の権限では利用できません</small></span>
            </div>
          );
          return (
            <Link className={terminal.primary ? "terminal-card primary" : "terminal-card"} key={terminal.href} href={terminal.href}>
              {body}
              <span className="terminal-card-foot"><small>{terminal.device}</small><ChevronRight size={20}/></span>
            </Link>
          );
        })}
      </div>
      <p className="terminal-help">各画面の利用には、端末の用途に応じたスタッフログインが必要です。各画面の上部「使い方」、または<Link href="/manual">操作マニュアル</Link>で操作手順を確認できます。</p>
    </Shell>
  );
}
