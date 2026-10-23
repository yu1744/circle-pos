"use client";

import Link from "next/link";
import { Calculator, ChevronRight, ChefHat, ClipboardList, CreditCard, Monitor, MonitorSmartphone, Printer, ReceiptText, ShoppingBag, SlidersHorizontal, Smartphone, Store, Ticket, TrendingUp, UsersRound } from "lucide-react";
import { Shell } from "@/components/ui";
import { useSession } from "@/components/session";
import { CASHIER_SCREENS, TERMINAL_SCREENS, type Screen } from "@/lib/screens";
import type { TerminalRole } from "@/types/order";

const ICONS: Record<string, typeof CreditCard> = {
  "/cashier": CreditCard, "/receipts": ReceiptText, "/register": Calculator, "/menu": SlidersHorizontal, "/sales": TrendingUp, "/staff": UsersRound, "/audit": ClipboardList, "/coupons": Ticket, "/store": Store, "/devices": Printer,
  "/kiosk": ShoppingBag, "/kitchen": ChefHat, "/pay": Smartphone, "/customer-display": MonitorSmartphone, "/monitor": Monitor,
};
/**
 * 端末ごとに1枚。受付・会計の画面（領収書・レジ点検・精算・メニュー管理など）は、開いたあと画面上部のタブで切り替えるので、
 * ここでは「受付・会計」の1枚にまとめる（同じものを2か所に並べない）。
 */
const CASHIER_ENTRY: Screen = { ...CASHIER_SCREENS[0], text: `会計と、${CASHIER_SCREENS.slice(1).map(s => s.label).join("・")}。開いたあと画面上部のタブで切り替えます`, group: "daily" };
const SCREENS: Screen[] = [CASHIER_ENTRY, ...TERMINAL_SCREENS];
export default function Home() {
  const session = useSession();
  // 未ログインの間はどの画面からでもログインできるため、ログイン済みのときだけ権限で絞る。
  const allowed = (role: TerminalRole) => !session.user || session.role === "admin" || session.role === role;
  return (
    <Shell manual="overview" title="端末メニュー" subtitle="端末の用途を選択">
      <section className="terminal-group">
        <div className="terminal-grid">
          {SCREENS.map(screen => {
            const Icon = ICONS[screen.href];
            // 端末（アカウント）はまとまりの見出しに出すので、カードには名前と内容だけを置く。
            const body = <>
              <span className="terminal-card-head"><span className="terminal-card-icon"><Icon size={34} strokeWidth={1.6}/></span><h2>{screen.label}</h2></span>
              <p>{screen.text}</p>
              <small className="terminal-card-device">{screen.device}</small>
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
      </section>
      <p className="terminal-help">各画面の利用には、端末の用途に応じたスタッフログインが必要です。各画面の上部「使い方」、または<Link href="/manual">操作マニュアル</Link>で操作手順を確認できます。</p>
    </Shell>
  );
}
