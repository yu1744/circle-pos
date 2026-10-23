"use client";
import { StaffBar } from "./staff-bar";
import { CashierTabs } from "./cashier-tabs";

/**
 * 受付・会計アカウントで使う画面の上部。機能ごとの2段のタブ（lib/screens と同じ順番）を置き、右端に担当者欄を置く。
 * staffRequired のときは、担当者を設定するまで切り替えのダイアログを閉じられない。
 */
/** badgeScan は担当者カード（QR）の読み取りで切り替えるか（QR リーダーがある会計の画面だけ）。 */
export function CashierNav({ staffRequired = true, badgeScan = false }: { staffRequired?: boolean; badgeScan?: boolean }) {
  return <div className="section-nav">
    <CashierTabs/>
    <StaffBar required={staffRequired} badgeScan={badgeScan}/>
  </div>;
}
