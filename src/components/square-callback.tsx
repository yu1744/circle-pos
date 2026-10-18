"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, CreditCard } from "lucide-react";
import { parseCallback } from "@/lib/square/protocol";
import { post } from "./session";
export function SquareCallback() {
  const payload = useRef<ReturnType<typeof parseCallback> | null>(null);
  const running = useRef(false);
  const [message, setMessage] = useState("Squareの決済結果を照合しています…");
  const [status, setStatus] = useState<"loading" | "paid" | "error">("loading");
  const [orderId, setOrderId] = useState("");
  const verify = useCallback(async () => {
    if (running.current) return; running.current = true; setStatus("loading");
    try {
      if (!payload.current) {
        const params = new URLSearchParams(window.location.search);
        if (params.has("unavailable")) throw new Error("Square POSアプリを開けませんでした。受付画面で決済状態を確認してください。");
        payload.current = parseCallback(params);
        // Keep the result for retry after a reload, then remove sensitive callback data from the URL.
        sessionStorage.setItem("krc-square-callback", JSON.stringify(payload.current));
        window.history.replaceState(null, "", "/cashier/callback");
      }
      const result = await post<{ orderId: string; status: string; message?: string }>("/api/square/callback", payload.current);
      setOrderId(result.orderId);
      setStatus(result.status === "paid" ? "paid" : "error");
      setMessage(result.status === "paid" ? "お会計が完了しました。商品をお渡ししてください。" : result.message || "決済結果を確認してください。");
      if (result.status === "paid") sessionStorage.removeItem("krc-square-callback");
    } catch (e) { setStatus("error"); setMessage((e as Error).message); }
    finally { running.current = false; }
  }, []);
  useEffect(() => {
    if (!window.location.search) {
      try { const saved = sessionStorage.getItem("krc-square-callback"); if (saved) payload.current = JSON.parse(saved); } catch { /* A malformed result is rejected by the server. */ }
    }
    void verify();
  }, [verify]);
  return <section className="setup-card"><div className="success-icon">{status === "paid" ? <Check size={32}/> : <CreditCard size={32}/>}</div><h2>{status === "paid" ? "決済を確認しました" : status === "loading" ? "確認しています" : "決済の確認が必要です"}</h2><p role="status">{message}</p>{status === "error" && <button onClick={verify}>もう一度確認する</button>}<Link className="button secondary" href={`/cashier${orderId ? `?order=${encodeURIComponent(orderId)}` : ""}`}>受付・お渡しへ戻る</Link></section>;
}
