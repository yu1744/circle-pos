"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CASHIER_GROUPS, groupOf, screensOf, type ScreenGroup } from "@/lib/screens";
import styles from "./cashier-tabs.module.css";

/**
 * 受付・会計アカウントの画面のタブ。画面が増えて1行に並べきれなくなったので、機能のまとまり（営業・商品・販促・管理・設定）と、
 * 今のまとまりの中の画面の2段にする。高さを増やさないよう、2段は縦に積まずに1行に並べる（左にまとまり、右にその中の画面）。
 * まとまりを押すと、そのまとまりの最初の画面を開く。並びと名前は lib/screens（端末メニュー・マニュアルと同じ）から作る。
 * スマートフォン幅では、まとまりのボタンを並べると今の画面のタブが画面の外に出てしまうので、まとまりは選択欄（OS の選択画面）にする。
 */
export function CashierTabs() {
  const path = usePathname();
  const router = useRouter();
  const group = groupOf(path);
  const label = CASHIER_GROUPS.find(g => g.key === group)?.label;
  const ref = useRef<HTMLElement>(null);
  // それでも幅が足りず横にスクロールするときは、今の画面のタブが見える位置に寄せる。
  useEffect(() => {
    const nav = ref.current, current = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !current || nav.scrollWidth <= nav.clientWidth) return;
    const box = nav.getBoundingClientRect(), tab = current.getBoundingClientRect();
    if (tab.right > box.right) nav.scrollLeft += tab.right - box.right + 8;
  }, [path]);
  return <nav ref={ref} className={styles.tabs} aria-label="受付・会計の画面">
    <ul className={styles.groups} aria-label="機能">
      {CASHIER_GROUPS.map(g => <li key={g.key}><Link href={screensOf(g.key)[0].href} aria-current={g.key === group ? "true" : undefined}>{g.label}</Link></li>)}
    </ul>
    <select className={styles.groupSelect} aria-label="機能" value={group} onChange={e => router.push(screensOf(e.target.value as ScreenGroup)[0].href)}>
      {CASHIER_GROUPS.map(g => <option key={g.key} value={g.key}>{g.label}</option>)}
    </select>
    <ul className={styles.screens} aria-label={`${label}の画面`}>
      {screensOf(group).map(s => <li key={s.href}><Link href={s.href} aria-current={path === s.href ? "page" : undefined}>{s.label}</Link></li>)}
    </ul>
  </nav>;
}
