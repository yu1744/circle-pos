"use client";
import { useEffect, useState } from "react";
import type { PrinterStatus } from "@/hooks/use-printer";
import { post } from "./session";
import { PrinterStatusDetails } from "./printer-status-details";

export function KioskPrinterStatus({ staffToken }: { staffToken: string }) {
  const [status, setStatus] = useState<{ enabled: boolean; printers: PrinterStatus[] } | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let stopped = false, timer: ReturnType<typeof setTimeout>;
    const update = async () => {
      try {
        const result = await post<{ enabled: boolean; printers: PrinterStatus[] }>("/api/printer/status", { staffToken });
        if (!stopped && Array.isArray(result.printers)) { setStatus(result); setError(""); setNow(Date.now()); }
      } catch { if (!stopped) setError("プリンタの状態を取得できません。接続を確認してください。"); }
      if (!stopped) timer = setTimeout(update, 5_000);
    };
    void update();
    return () => { stopped = true; clearTimeout(timer); };
  }, [staffToken]);
  return <section className="kiosk-printer-status" aria-label="プリンタの状態">
    <h3>プリンタの状態</h3>
    {error ? <p className="alert">{error}</p> : status ? <PrinterStatusDetails {...status} now={now}/> : <p>状態を確認しています…</p>}
  </section>;
}
