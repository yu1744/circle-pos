"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { PrinterStatus } from "@/hooks/use-printer";
import { PRINTER_STALE_MS } from "@/lib/printer/epson";
import { failureReason } from "@/lib/printer/failure";
import { Toast } from "./toast";
import { useNotificationSound } from "@/lib/sound";

/** 印刷の失敗を知らせる時間（これより前の失敗は出さない）。 */
const FAILURE_SHOW_MS = 10 * 60_000;

/**
 * 受付・会計の画面の右上に出すお知らせ（本文を押し下げない）。レジ開け前・読み取りの結果・プリンタの未接続・印刷の失敗。
 * 続いている状態（未接続など）は、閉じても内容が変わればまた出す。
 */
export function CashierNotices({ registerClosed, registerError, scanError, message, printers, onDismissScan, onDismissMessage, onOpenOrder }: {
  registerClosed: boolean; registerError: string; scanError: string; message: string; printers: PrinterStatus[];
  onDismissScan: () => void; onDismissMessage: () => void; onOpenOrder: (orderId: string) => void;
}) {
  useNotificationSound(registerError ? [`register:${registerError}`] : []);
  return <>
    {registerClosed && <Toast tone="warning">レジ開け前、または精算後のため会計できません。<Link href="/register">レジ点検・精算</Link>でレジ開けしてください。</Toast>}
    {registerError && <Toast tone="error">{registerError}</Toast>}
    <PrinterNotices printers={printers} onOpenOrder={onOpenOrder}/>
    {scanError && <Toast key={scanError} tone="error" onClose={onDismissScan}>{scanError}</Toast>}
    {message && <Toast key={message} tone="success" onClose={onDismissMessage} autoHide={6000}>{message}</Toast>}
  </>;
}

/** 番号札プリンタの未接続・エラーと、直近に印刷できなかったもの（どの注文の何か）。 */
function PrinterNotices({ printers, onOpenOrder }: { printers: PrinterStatus[]; onOpenOrder: (orderId: string) => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 10_000); return () => clearInterval(timer); }, []);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const dismiss = useCallback((key: string) => setDismissed(list => [...list, key]), []);
  const stale = printers.filter(p => now - p.lastSeenAt > PRINTER_STALE_MS);
  const offlineKey = `offline:${stale.map(p => p.id).join(",")}`;
  const failures = printers.flatMap(p => p.lastFailure && now - p.lastFailure.at < FAILURE_SHOW_MS ? [{ printer: p.id, ...p.lastFailure }] : []);
  useNotificationSound([
    ...(stale.length > 0 && !dismissed.includes(offlineKey) ? [offlineKey] : []),
    ...failures.map(f => `failure:${f.printer}:${f.at}`).filter(key => !dismissed.includes(key)),
  ]);
  return <>
    {stale.length > 0 && !dismissed.includes(offlineKey) && <Toast tone="warning" onClose={() => dismiss(offlineKey)}>番号札プリンタ{stale.map(p => p.id !== "default" ? `（${p.id}）` : "").join("")}がつながっていません。電源・用紙・ネットワークを確認してください。</Toast>}
    {failures.map(f => {
      const key = `failure:${f.printer}:${f.at}`;
      if (dismissed.includes(key)) return null;
      return <Toast key={key} tone="error" onClose={() => dismiss(key)}>
        <b>{f.label}を印刷できませんでした</b>（{failureReason(f.code)}）。プリンタを確かめてから印刷し直してください。
        {f.orderId && <button type="button" className="text-button toast-action" onClick={() => { onOpenOrder(f.orderId!); dismiss(key); }}>この注文を開く</button>}
      </Toast>;
    })}
  </>;
}
