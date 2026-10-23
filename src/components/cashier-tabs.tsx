"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CASHIER_GROUPS, groupOf, screensOf } from "@/lib/screens";
import styles from "./cashier-tabs.module.css";

/**
 * 受付・会計アカウントの画面のタブ。機能のまとまり（受付・会計・商品・販促・管理・設定）は端末メニューで選ぶので、
 * ここには今のまとまりの画面だけを並べる（まとまりの切り替えの段を置かず、タブを1行に収める）。
 * ほかのまとまりへは、上部バーの「メニュー」から端末メニューに戻って移る。並びと名前は lib/screens（端末メニュー・マニュアルと同じ）から作る。
 */
export function CashierTabs() {
  const path = usePathname();
  const group = groupOf(path);
  const label = CASHIER_GROUPS.find(g => g.key === group)?.label;
  const ref = useRef<HTMLElement>(null);
  // 幅が足りず横にスクロールするときは、今の画面のタブが見える位置に寄せる。
  useEffect(() => {
    const nav = ref.current, current = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !current || nav.scrollWidth <= nav.clientWidth) return;
    const box = nav.getBoundingClientRect(), tab = current.getBoundingClientRect();
    if (tab.right > box.right) nav.scrollLeft += tab.right - box.right + 8;
  }, [path]);
  return <nav ref={ref} className={styles.tabs} aria-label="受付・会計の画面">
    <ul className={styles.screens} aria-label={`${label}の画面`}>
      {screensOf(group).map(s => <li key={s.href}><Link href={s.href} aria-current={path === s.href ? "page" : undefined}>{s.label}</Link></li>)}
    </ul>
  </nav>;
}
