"use client";
import { useEffect, useId, useRef, useState } from "react";
import styles from "./kiosk-number.module.css";

/** 自動で注文画面に戻るまでの秒数。お客様が番号を控える（写真を撮る・メモする）のに足りる長さにする。 */
export const NUMBER_NOTICE_SECONDS = 20;

/**
 * 番号札を出せないまま注文画面に戻すときに、お客様へ呼出番号をもう一度大きく見せる画面。
 * スタッフの操作ダイアログを閉じた直後に戻ると、番号を控える前に注文画面へ切り替わってしまうため、
 * 番号を画面いっぱいに出し、「注文画面に戻る」か一定時間たってから onDone を呼ぶ。
 */
export function NumberNotice({ callNumber, onDone }: { callNumber: string; onDone: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [remaining, setRemaining] = useState(NUMBER_NOTICE_SECONDS);
  // 親の再描画で onDone が作り直されても、残り時間を数え直さないように最新の関数だけを持つ。
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; }, [onDone]);
  useEffect(() => { const dialog = ref.current; if (dialog && !dialog.open) dialog.showModal(); }, []);
  useEffect(() => {
    const timer = setInterval(() => setRemaining(value => Math.max(0, value - 1)), 1000);
    const reset = setTimeout(() => done.current(), NUMBER_NOTICE_SECONDS * 1000);
    return () => { clearInterval(timer); clearTimeout(reset); };
  }, []);
  // Esc では閉じない（お客様が番号を見る前に消えないように）。戻るのはボタンか時間切れだけ。
  return <dialog ref={ref} className={styles.notice} aria-labelledby={titleId} onCancel={event => event.preventDefault()}>
    <div className={styles.body}>
      <p className={styles.eyebrow}>あなたの呼出番号</p>
      {/* 注文完了の画面と同じ山吹の札。.receipt-number は付けない（完了画面用の大きさの指定が、この画面の大きさより優先されるため）。 */}
      <strong className={`fuda fuda-bold ${styles.number}`}>{callNumber}</strong>
      <h2 id={titleId} className={styles.title}>この番号でお呼びします</h2>
      <p className={styles.message}>番号札はお出しできませんでした。<br/><b>番号をお控えください。</b></p>
      <button type="button" className={styles.back} onClick={() => done.current()}>注文画面に戻る</button>
      <p className={styles.countdown} role="timer" aria-live="off">{remaining}秒後に注文画面に戻ります</p>
    </div>
  </dialog>;
}
