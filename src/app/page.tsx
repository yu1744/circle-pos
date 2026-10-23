"use client";

import Link from "next/link";
import { ClipboardList, ChevronRight, ChefHat, CreditCard, Monitor, MonitorSmartphone, Settings, ShoppingBag, SlidersHorizontal, Smartphone, UsersRound } from "lucide-react";
import { Shell } from "@/components/ui";
import { useSession } from "@/components/session";
import { CASHIER_GROUPS, TERMINAL_SCREENS, screensOf, type Screen, type ScreenGroup } from "@/lib/screens";
import type { TerminalRole } from "@/types/order";
import styles from "./home.module.css";
import { TodayStatus } from "@/components/today-status";
import { useSquarePlatform } from "@/hooks/use-square-platform";

/**
 * 受付・会計アカウントの画面は、機能のまとまり（受付・会計／商品・販促／管理／設定）ごとに1枚にし、まとまりの最初の画面を開く。
 * まとまりの中の画面は、開いたあと画面上部のタブで切り替える（画面の中にはまとまりの切り替えを置かない）ので、カードには中の画面の名前を並べる。
 * ほかの端末は端末ごとに1枚。カードが増えても1画面に収まるよう、受付・会計アカウントの行と、ほかの端末の行に分ける。
 */
const GROUP_ENTRIES: Screen[] = CASHIER_GROUPS.map(g => {
  const screens = screensOf(g.key);
  // 画面の名前の途中で折り返さないよう、「／」のあとでだけ折り返す（ゼロ幅スペース＋CSS の keep-all）。
  return { ...screens[0], label: g.label, text: screens.map(s => s.label).join("／\u200b") };
});
const GROUP_ICONS: Record<ScreenGroup, typeof CreditCard> = { sales: CreditCard, products: SlidersHorizontal, admin: UsersRound, settings: Settings };
const ICONS: Record<string, typeof CreditCard> = {
  "/surveys": ClipboardList,
  ...Object.fromEntries(CASHIER_GROUPS.map(g => [screensOf(g.key)[0].href, GROUP_ICONS[g.key]])),
  "/kiosk": ShoppingBag, "/kitchen": ChefHat, "/pay": Smartphone, "/customer-display": MonitorSmartphone, "/monitor": Monitor,
};
export default function Home() {
  const session = useSession();
  const square = useSquarePlatform();
  // 未ログインの間はどの画面からでもログインできるため、ログイン済みのときだけ権限で絞る。
  const allowed = (role: TerminalRole) => !session.user || session.role === "admin" || session.role === role;
  // 受付・会計アカウントのまとまりは、行の見出しにアカウントを出すので、カードには使う端末を添えない。
  const card = (screen: Screen, device: boolean) => {
    const Icon = ICONS[screen.href];
    const body = <>
      <span className="terminal-card-head"><span className="terminal-card-icon"><Icon size={30} strokeWidth={1.6}/></span><h2>{screen.label}</h2></span>
      <p>{screen.text}</p>
      {device && <small className="terminal-card-device">{screen.device}</small>}
    </>;
    const unsupported = screen.href === "/pay" && !square;
    if (unsupported || !allowed(screen.role)) return (
      <div className="terminal-card disabled" key={screen.href} aria-disabled="true">
        {body}
        <span className="terminal-card-foot"><small>{unsupported ? "スマートフォン・タブレットで利用できます（iPhone・iPad・Android）" : "この端末の権限では利用できません"}</small></span>
      </div>
    );
    return (
      <Link className={screen === GROUP_ENTRIES[0] ? "terminal-card primary" : "terminal-card"} key={screen.href} href={screen.href}>
        {body}
        <ChevronRight className="terminal-card-arrow" size={20} aria-hidden="true"/>
      </Link>
    );
  };
  return (
    <Shell manual="overview" title="端末メニュー" subtitle="端末の用途を選択" fill>
      {/* 売上と注文は受付・会計アカウントだけが読めるので、その端末（と管理者）のときだけ出す。 */}
      {(session.role === "cashier" || session.role === "admin") && <TodayStatus/>}
      <section className={`terminal-group ${styles.section} ${styles.main}`} aria-labelledby="home-cashier">
        <h2 id="home-cashier" className={styles.heading}>受付・会計アカウント<small>開いたあと、画面上部のタブで中の画面を切り替えます</small></h2>
        <div className={`terminal-grid ${styles.groups}`}>{GROUP_ENTRIES.map(screen => card(screen, false))}</div>
      </section>
      <section className={`terminal-group ${styles.section} ${styles.other}`} aria-labelledby="home-terminals">
        <h2 id="home-terminals" className={styles.heading}>ほかの端末</h2>
        <div className={`terminal-grid ${styles.terminals}`}>{TERMINAL_SCREENS.map(screen => card(screen, true))}</div>
      </section>
    </Shell>
  );
}
