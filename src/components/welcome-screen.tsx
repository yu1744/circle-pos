"use client";
import type { ReactNode } from "react";
import { ArrowRight, Clock3, Store, Ticket } from "lucide-react";
import styles from "./welcome-screen.module.css";

export function WelcomeScreen({ mode, storeName, waitMinutes, onStart, children }: {
  mode: "kiosk" | "checkout"; storeName: string; waitMinutes?: number | null; onStart?: () => void; children?: ReactNode;
}) {
  const kiosk = mode === "kiosk";
  return <div data-testid="welcome-screen" className={`${styles.scene} ${kiosk ? "kiosk-attract kiosk-screen-arrive" : ""}`} aria-labelledby={kiosk ? "welcome-title" : "checkout-welcome-title"}>
    <div className={styles.brand}><Store size={24} aria-hidden="true"/><span>{storeName || (kiosk ? "セルフ注文" : "お会計")}</span><small>{kiosk ? "セルフ注文" : "お会計のご案内"}</small></div>
    <div className={styles.greeting}>
      <span className={styles.rule} aria-hidden="true"/>
      <h2 id={kiosk ? "welcome-title" : "checkout-welcome-title"}>いらっしゃいませ</h2>
      <p>{kiosk ? "お好きな商品を、ゆっくりお選びください。" : "お会計の内容を、こちらに表示します。"}</p>
    </div>
    <div className={styles.footer}>
      {kiosk ? <>
        <button className={`kiosk-start ${styles.start}`} onClick={onStart}>タッチして注文をはじめる<ArrowRight size={26} aria-hidden="true"/></button>
        <div className={styles.notes}><p>お会計は商品のお受け取り時に</p>{waitMinutes !== null && waitMinutes !== undefined && <p className="kiosk-attract-wait"><Clock3 size={18} aria-hidden="true"/>ただいまのお待ち時間 約{waitMinutes}分<span>（目安）</span></p>}</div>
      </> : <div className={styles.guidance}><Ticket size={36} strokeWidth={1.4} aria-hidden="true"/><div><strong>番号札をご用意ください</strong><p>お会計の際に、スタッフへお渡しください。</p></div></div>}
      {children}
    </div>
  </div>;
}
