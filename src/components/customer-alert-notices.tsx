"use client";
import { useEffect, useRef, useState } from "react";
import { playSound, useSoundUnlock } from "@/lib/sound";
import { CUSTOMER_SOURCES, type CustomerAlert } from "@/lib/customer-alerts/domain";
import { post, useSession } from "./session";
import { Toast } from "./toast";

export function CustomerAlertNotices() {
  const session = useSession();
  const soundReady = useSoundUnlock();
  const sounded = useRef(new Set<string>());
  const [alerts, setAlerts] = useState<CustomerAlert[]>([]), [dismissed, setDismissed] = useState<string[]>([]);
  const allowed = !!session.user && (session.role === "cashier" || session.role === "admin");
  const dismissedKey = `krc-dismissed-customer-alerts:${session.user?.uid ?? ""}`;
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(dismissedKey) ?? "[]");
      setDismissed(Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string").slice(-200) : []);
    } catch { setDismissed([]); }
  }, [dismissedKey]);
  useEffect(() => {
    if (!allowed) return;
    let stopped = false, timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try { const result = await post<{ alerts: CustomerAlert[] }>("/api/customer-alerts", { action: "list" }); if (!stopped) setAlerts(Array.isArray(result.alerts) ? result.alerts : []); }
      catch { /* 通知取得に失敗しても会計の操作を妨げない。 */ }
      if (!stopped) timer = setTimeout(load, 5_000);
    };
    void load();
    return () => { stopped = true; clearTimeout(timer); };
  }, [allowed]);
  const visible = alerts.filter(alert => !dismissed.includes(alert.eventId));
  useEffect(() => {
    if (!soundReady || !allowed) return;
    const fresh = alerts.filter(alert => !sounded.current.has(alert.eventId) && !dismissed.includes(alert.eventId));
    if (fresh.length && playSound("alert")) fresh.forEach(alert => sounded.current.add(alert.eventId));
  }, [alerts, allowed, dismissed, soundReady]);
  if (!allowed || !visible.length) return null;
  return <Toast tone="error" onClose={() => {
    const ids = [...new Set([...dismissed, ...visible.map(alert => alert.eventId)])].slice(-200);
    setDismissed(ids);
    try { localStorage.setItem(dismissedKey, JSON.stringify(ids)); } catch { /* 保存不可でも現在の画面では閉じられる。 */ }
  }}>
    <b>お客様の端末でエラーが発生しました</b>
    {visible.slice(0, 3).map(alert => <p key={alert.eventId}>{CUSTOMER_SOURCES[alert.source]}{alert.callNumber ? `・${alert.callNumber}` : ""}（{new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" }).format(alert.updatedAt)}）：{alert.message}</p>)}
    {visible.length > 3 && <p>ほか{visible.length - 3}件。お客様の端末を確認してください。</p>}
  </Toast>;
}
