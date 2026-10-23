"use client";
import { useState } from "react";
import { yen } from "./ui";

/**
 * Square 連携の不具合で、Square アプリで直接決済したときに、手動で会計済みにする欄。
 * Square に問い合わせて確かめられないので、アプリの取引履歴で金額を確かめたことをチェックしてもらい、メモ（任意）と担当者を記録する。
 */
export function SquareManualComplete({ amount, disabled, onComplete }: { amount: number; disabled: boolean; onComplete: (note: string) => Promise<boolean> }) {
  const [checked, setChecked] = useState(false); const [note, setNote] = useState("");
  return <details className="square-manual">
    <summary>Squareアプリで直接決済した場合（連携の不具合のとき）</summary>
    <p>このシステムから Square を開けない・戻ってこないときに、Square アプリで直接決済したら使います。Square アプリの取引履歴で、この注文の金額の決済が完了していることを確かめてください。精算のときに Square アプリの売上と照らし合わせます。</p>
    <label className="checkbox"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)}/>Squareアプリで {yen(amount)} の決済が完了していることを確認しました</label>
    <label>メモ（任意：取引の番号・カードの下4桁など）<input value={note} maxLength={80} onChange={e => setNote(e.target.value)} autoComplete="off"/></label>
    <button type="button" className="secondary wide" disabled={disabled || !checked} onClick={async () => { if (await onComplete(note.trim())) { setChecked(false); setNote(""); } }}>手動で会計済みにする</button>
  </details>;
}
