"use client";
import type { PrinterStatus } from "@/hooks/use-printer";
import { printerState } from "@/lib/printer/epson";
import { failureReason } from "@/lib/printer/failure";

const time = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(at);
const labels = { ok: "接続中", off: "オフ", none: "未接続", stale: "未接続", error: "エラー" };

/** 機器設定と、セルフ注文のスタッフ対応で同じ状態を表示する。 */
export function PrinterStatusDetails({ printers, enabled, now }: { printers: PrinterStatus[]; enabled: boolean; now: number }) {
  const state = printerState(printers, enabled, now);
  return <div className="printer-status-details">
    <p className={`device-state ${state === "ok" ? "ok" : state === "off" ? "off" : "bad"}`} role="status">状態：{labels[state]}{state === "none" && "（プリンタから一度も問い合わせがありません。電源・ネットワーク・Server Direct Print の設定を確認してください）"}{state === "stale" && "（問い合わせが途絶えています。電源・ネットワークを確認してください）"}{state === "error" && "（用紙・カバーを確認してください）"}</p>
    {printers.map(printer => <dl className="info-list device-info" key={printer.id}>
      {printers.length > 1 && <div className="device-info-name"><dt>{printer.id === "default" ? "プリンタ" : printer.id}</dt></div>}
      <div><dt>最終問い合わせ</dt><dd>{time(printer.lastSeenAt)}</dd></div>
      <div><dt>印刷待ち</dt><dd>{printer.waiting ?? 0}件</dd></div>
      {printer.lastError && <div className="warn"><dt>直近のエラー</dt><dd>{failureReason(printer.lastError)}<br/><small>{printer.lastError}{printer.lastErrorAt ? `（${time(printer.lastErrorAt)}）` : ""}</small></dd></div>}
    </dl>)}
  </div>;
}
