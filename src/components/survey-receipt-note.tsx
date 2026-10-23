"use client";
/** QRがある印刷物だけにアンケートの導線を表示する。 */
export function SurveyReceiptNote({ hasQr = false }: { hasQr?: boolean }) {
  return hasQr ? <span>スマートフォンで読み取ると<br/>待ち状況の確認・アンケートへの回答ができます</span> : null;
}
