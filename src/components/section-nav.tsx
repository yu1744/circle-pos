"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { StaffBar } from "./staff-bar";
import { CASHIER_SCREENS } from "@/lib/screens";

/**
 * 受付・会計アカウントで使う画面のタブ。端末メニューと同じ一覧（lib/screens）を同じ順番で置き、右端に担当者欄を置く。
 * staffRequired のときは、担当者を設定するまで切り替えのダイアログを閉じられない。
 */
/** badgeScan は担当者カード（QR）の読み取りで切り替えるか（QR リーダーがある会計の画面だけ）。 */
export function CashierNav({ staffRequired = true, badgeScan = false }: { staffRequired?: boolean; badgeScan?: boolean }) {
  const path = usePathname();
  return <div className="section-nav">
    <nav className="section-tabs" aria-label="受付・会計の画面">{CASHIER_SCREENS.map(t => <Link key={t.href} href={t.href} aria-current={path === t.href ? "page" : undefined}>{t.label}</Link>)}</nav>
    <StaffBar required={staffRequired} badgeScan={badgeScan}/>
  </div>;
}
