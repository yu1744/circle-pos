"use client";
import { QrCode } from "lucide-react";
import styles from "./staff-badge-preview.module.css";

/**
 * 担当者カード（名札）の見本。紙の真ん中で山折りにしたときの表（店名・名前）と裏（QR）を並べて見せる。
 * QR の中身（合言葉）は印刷するときにだけ作るので、見本では QR の場所だけを示す。
 */
export function StaffBadgePreview({ name, storeName, reissue = false }: { name: string; storeName: string; reissue?: boolean }) {
  return <figure className={styles.preview} aria-label="担当者カードの見本">
    <div className={styles.panels}>
      <div className={styles.panel} aria-label="表">
        <span className={styles.side}>表</span>
        {storeName && <b className={styles.store}>{storeName}</b>}
        <span className={styles.role}>ス タ ッ フ</span>
        <strong className={styles.name}>{name || "（名前）"}</strong>
        <small>{reissue ? "担当者カード（再発行）" : "担当者カード"}</small>
      </div>
      <div className={styles.panel} aria-label="裏">
        <span className={styles.side}>裏</span>
        <QrCode className={styles.qr} strokeWidth={1.2} aria-hidden="true"/>
        <small>会計の画面で QR リーダーに読ませると、<br/>この担当者に切り替わります。</small>
      </div>
    </div>
    <figcaption>レシートプリンタから出た紙を真ん中で山折りにすると、表に名前、裏に QR がくる名札になります（裏は上下を逆さに印字します）。</figcaption>
  </figure>;
}
