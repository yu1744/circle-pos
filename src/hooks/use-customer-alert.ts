"use client";
import { useEffect, useRef } from "react";
import { post } from "@/components/session";
import type { CustomerSource } from "@/lib/customer-alerts/domain";

/** 通信できない間は端末内に残し、復旧後に再送する。画像・ID・パスは送らない。 */
export function useReportCustomerAlert(source: CustomerSource, message: string, callNumber?: string) {
  const last = useRef("");
  const current = useRef({ message, callNumber });
  current.current = { message, callNumber };
  useEffect(() => {
    let stopped = false, sending = false;
    let runtimeMessage = "";
    let pending: { action: "report"; source: CustomerSource; message: string; callNumber?: string; eventId: string; terminalId: string } | null = null;
    const key = `krc-customer-alert:${source}`;
    try { pending = JSON.parse(sessionStorage.getItem(key) ?? "null"); } catch { /* 保存できない端末でも画面の操作は続ける。 */ }
    const send = async () => {
      if (sending || stopped) return;
      const { callNumber } = current.current;
      const message = current.current.message || runtimeMessage;
      const signature = `${message}:${callNumber ?? ""}`;
      if (message && signature !== last.current) {
        let terminalId = crypto.randomUUID();
        try { terminalId = (sessionStorage.getItem("krc-terminal-id") || terminalId) as typeof terminalId; sessionStorage.setItem("krc-terminal-id", terminalId); } catch { /* メモリ内の識別子を使う。 */ }
        pending = { action: "report", source, message: message.slice(0, 500), ...(callNumber ? { callNumber } : {}), terminalId, eventId: crypto.randomUUID() };
        last.current = signature;
        try { sessionStorage.setItem(key, JSON.stringify(pending)); } catch { /* 保存できなくても通信は試みる。 */ }
      }
      if (!message) last.current = "";
      if (!pending || navigator.onLine === false) return;
      const report = pending;
      sending = true;
      try {
        await post("/api/customer-alerts", report);
        if (!stopped && pending?.eventId === report.eventId) { pending = null; try { sessionStorage.removeItem(key); } catch { /* 通知自体は完了。 */ } }
      } catch { /* 通信復旧後に同じイベントIDで再送する。 */ }
      finally { sending = false; }
    };
    void send();
    const timer = setInterval(() => void send(), 5_000);
    const resume = () => void send();
    const runtimeError = () => { runtimeMessage = "画面の処理でエラーが発生しました。お客様の端末を確認してください。"; void send(); };
    window.addEventListener("online", resume);
    window.addEventListener("error", runtimeError);
    window.addEventListener("unhandledrejection", runtimeError);
    return () => { stopped = true; clearInterval(timer); window.removeEventListener("online", resume); window.removeEventListener("error", runtimeError); window.removeEventListener("unhandledrejection", runtimeError); };
  }, [source, message, callNumber]);
}
