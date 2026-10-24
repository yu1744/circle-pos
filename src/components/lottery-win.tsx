"use client";
import type { CSSProperties } from "react";
import { Gift, Ticket, CheckCircle2 } from "lucide-react";
import styles from "./lottery-win.module.css";
export function LotteryWin({ label, extraCoupons = 0, printing, failed }: { label: string; extraCoupons?: number; printing: boolean; failed: boolean }) {
  const total = 2 + extraCoupons;
  return <section className={`lottery-win ${styles.win}`} role="status" aria-label="抽選当選のお知らせ">
    <div className={styles.confetti} aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ "--i": i, "--drift": `${(i % 7 - 3) * 16}px`, "--turn": `${i * 37}deg` } as CSSProperties}/>)}</div>
    <div className={styles.content}>
      <span className={styles.gift} aria-hidden="true"><Gift size={44}/></span>
      <h3>おめでとうございます！</h3><p className={styles.prize}><b>当選！ {label}</b></p>
      <span className={styles.usable}>この会計で使えます</span>
      <p className={styles.count}>合計<strong>{total}</strong>枚、{total}枚ともお取りください</p>
      <div className={styles.papers}>
        <div><Ticket size={28} aria-hidden="true"/><b>番号札</b><span>1枚</span></div>
        <span className={styles.plus} aria-hidden="true">＋</span>
        <div><Gift size={28} aria-hidden="true"/><b>当選券</b><span>1枚</span></div>
        {extraCoupons > 0 && <><span className={styles.plus} aria-hidden="true">＋</span><div><Ticket size={28} aria-hidden="true"/><b>次回用クーポン</b><span>{extraCoupons}枚</span></div></>}
      </div>
      <p className={styles.note}>{failed ? "印刷できない券があります。スタッフにお声がけください。" : printing ? "続けて印刷しています。最後の1枚が出るまでお待ちください。" : <><CheckCircle2 size={18} aria-hidden="true"/>お取り忘れがないかお確かめください。</>}</p>
    </div>
  </section>;
}
