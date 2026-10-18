import Link from "next/link";
import { ChevronRight, ChefHat, CreditCard, Monitor, ShoppingBag, SlidersHorizontal, TrendingUp } from "lucide-react";
import { Shell } from "@/components/ui";
const terminals = [
  { href: "/cashier", label: "レジ（受付・会計）", text: "呼出番号から注文を選び、現金／Squareで会計して手渡し", device: "受付・会計アカウント", icon: CreditCard, primary: true },
  { href: "/kiosk", label: "セルフ注文", text: "商品選択・注文受付・呼出番号の発行", device: "お客様用タブレット", icon: ShoppingBag },
  { href: "/kitchen", label: "調理管理", text: "注文の確認・調理完了・調理待ちへ戻す", device: "厨房端末", icon: ChefHat },
  { href: "/monitor", label: "呼出表示", text: "受取待ち番号の表示・音声案内", device: "店頭モニター", icon: Monitor },
  { href: "/menu", label: "メニュー管理", text: "商品・価格・カテゴリ・販売状態の編集", device: "受付・会計アカウント", icon: SlidersHorizontal },
  { href: "/sales", label: "売上管理", text: "日別・商品別集計・CSV出力", device: "受付・会計アカウント", icon: TrendingUp },
];
export default function Home() {
  return (
    <Shell title="端末メニュー" subtitle="端末の用途を選択">
      <div className="terminal-grid">
        {terminals.map(({ icon: Icon, ...terminal }) => (
          <Link className={terminal.primary ? "terminal-card primary" : "terminal-card"} key={terminal.href} href={terminal.href}>
            <span className="terminal-card-icon"><Icon size={26} strokeWidth={1.7}/></span>
            <h2>{terminal.label}</h2>
            <p>{terminal.text}</p>
            <span className="terminal-card-foot"><small>{terminal.device}</small><ChevronRight size={20}/></span>
          </Link>
        ))}
      </div>
      <p className="terminal-help">各画面の利用には、端末の用途に応じたスタッフログインが必要です。</p>
    </Shell>
  );
}
