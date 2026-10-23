"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./loading-indicator.module.css";

/** 実際の印刷状態とは独立した、処理中を示す番号札のアニメーション。 */
export function LoadingIndicator({ description = "読み込んでいます…", fullPage = false, overlay = true }: { description?: string; fullPage?: boolean; overlay?: boolean }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const content = <div className={`${styles.loading}${overlay ? ` ${styles.overlay}` : fullPage ? ` ${styles.fullPage}` : ""}`} role="status" aria-live="polite" aria-atomic="true">
    <div className={styles.content}>
    <div className={styles.scene} aria-hidden="true">
      <span className={styles.halo}/>
      <span className={styles.printer}><i className={styles.light}/><span className={styles.slot}/></span>
      <span className={styles.paperWindow}>
        <span className={styles.ticket}>
          <span className={styles.ticketLines}><i/><i/></span>
          <svg className={styles.check} viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="14"/><path d="m9 16 5 5 9-10"/></svg>
          <span className={styles.perforation}/>
        </span>
      </span>
      <span className={styles.dots}><i/><i/><i/></span>
    </div>
    <p className={styles.description}>{description}</p>
    </div>
  </div>;
  // 親画面の transform や overflow の影響を受けず、レイアウトの高さも消費しない。
  return overlay ? mounted ? createPortal(content, document.body) : null : content;
}
