"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { StaffBar } from "./staff-bar";

/** 受付・会計アカウントで使う画面のタブ。どの画面でも同じ順番・同じ位置に置き、右端に担当者欄を置く。 */
const TABS = [
  { href: "/cashier", label: "受付・会計" },
  { href: "/register", label: "レジ点検・精算" },
  { href: "/menu", label: "メニュー管理" },
  { href: "/sales", label: "売上管理" },
  { href: "/staff", label: "担当者管理" },
  { href: "/audit", label: "操作ログ" },
];
/** staffRequired のときは、担当者を設定するまで切り替えのダイアログを閉じられない。 */
export function CashierNav({ staffRequired = true }: { staffRequired?: boolean }) {
  const path = usePathname();
  return <div className="section-nav">
    <nav className="section-tabs" aria-label="受付・会計の画面">{TABS.map(t => <Link key={t.href} href={t.href} aria-current={path === t.href ? "page" : undefined}>{t.label}</Link>)}</nav>
    <StaffBar required={staffRequired}/>
  </div>;
}
