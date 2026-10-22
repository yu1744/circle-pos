"use client";

import Link from "next/link";
import { Calculator, ChevronRight, ChefHat, ClipboardList, CreditCard, Monitor, Printer, ReceiptText, ShoppingBag, SlidersHorizontal, Smartphone, Ticket, TrendingUp, UsersRound } from "lucide-react";
import { Shell } from "@/components/ui";
import { useSession } from "@/components/session";
import { CASHIER_SCREENS, TERMINAL_SCREENS, type Screen } from "@/lib/screens";
import type { TerminalRole } from "@/types/order";

const ICONS: Record<string, typeof CreditCard> = {
  "/cashier": CreditCard, "/receipts": ReceiptText, "/register": Calculator, "/menu": SlidersHorizontal, "/sales": TrendingUp, "/staff": UsersRound, "/audit": ClipboardList, "/coupons": Ticket, "/devices": Printer,
  "/kiosk": ShoppingBag, "/kitchen": ChefHat, "/pay": Smartphone, "/monitor": Monitor,
};
/** 端末ごとにまとめる。受付・会計の端末は、画面上部のタブと同じ画面を同じ順番で並べ、毎日の営業で使う画面を目立たせる。 */
const GROUPS: { title: string; note: string; screens: Screen[] }[] = [
  { title: "受付・会計の端末", note: "受付・会計アカウント。画面上部のタブと同じ並びです（管理の画面の変更は、多くが責任者のみ）", screens: CASHIER_SCREENS },
  { title: "そのほかの端末", note: TERMINAL_SCREENS.map(s => `${s.label}：${s.device}`).join("／"), screens: TERMINAL_SCREENS },
];
export default function Home() {
  const session = useSession();
  // 未ログインの間はどの画面からでもログインできるため、ログイン済みのときだけ権限で絞る。
  const allowed = (role: TerminalRole) => !session.user || session.role === "admin" || session.role === role;
  return (
    <Shell manual="overview" title="端末メニュー" subtitle="端末の用途を選択">
      {GROUPS.map(group => <section className="terminal-group" key={group.title}>
        <h2 className="terminal-group-title">{group.title}<small>{group.note}</small></h2>
        <div className="terminal-grid">
          {group.screens.map(screen => {
            const Icon = ICONS[screen.href];
            // 端末（アカウント）はまとまりの見出しに出すので、カードには名前と内容だけを置く。
            const body = <>
              <span className="terminal-card-head"><span className="terminal-card-icon"><Icon size={24} strokeWidth={1.7}/></span><h2>{screen.label}</h2></span>
              <p>{screen.text}</p>
            </>;
            if (!allowed(screen.role)) return (
              <div className="terminal-card disabled" key={screen.href} aria-disabled="true">
                {body}
                <span className="terminal-card-foot"><small>この端末の権限では利用できません</small></span>
              </div>
            );
            return (
              <Link className={screen.group === "daily" ? "terminal-card primary" : "terminal-card"} key={screen.href} href={screen.href}>
                {body}
                <ChevronRight className="terminal-card-arrow" size={20} aria-hidden="true"/>
              </Link>
            );
          })}
        </div>
      </section>)}
      <p className="terminal-help">各画面の利用には、端末の用途に応じたスタッフログインが必要です。各画面の上部「使い方」、または<Link href="/manual">操作マニュアル</Link>で操作手順を確認できます。</p>
    </Shell>
  );
}
