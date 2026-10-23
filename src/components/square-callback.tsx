"use client";
import { LoadingIndicator } from "./loading-indicator";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, CreditCard } from "lucide-react";
import { SQUARE_RETURN_KEY, parseCallback } from "@/lib/square/protocol";
import { post } from "./session";
export function SquareCallback() {
  const payload = useRef<ReturnType<typeof parseCallback> | null>(null);
  const running = useRef(false);
  const [message, setMessage] = useState("Squareの決済結果を照合しています…");
  const [status, setStatus] = useState<"loading" | "paid" | "error">("loading");
  const [orderId, setOrderId] = useState("");
  // スマホの決済待機画面から始めた決済は、終わったら待機画面に戻る。決済待機から始めたかは、サーバーの照合結果（relayed）と、
  // 端末に残した印（同じブラウザで戻ってきたとき）の両方で判断する。
  const [returnTo, setReturnTo] = useState<string | null>(null);
  // 戻り先は1回だけ使う（残すと、同じ端末で受付・会計から始めた決済まで待機画面に戻ってしまう）。
  useEffect(() => { try { setReturnTo(localStorage.getItem(SQUARE_RETURN_KEY)); localStorage.removeItem(SQUARE_RETURN_KEY); } catch { setReturnTo(null); } }, []);
  useEffect(() => {
    if (status !== "paid" || returnTo !== "/pay") return;
    const timer = setTimeout(() => { window.location.href = "/pay"; }, 2_000);
    return () => clearTimeout(timer);
  }, [status, returnTo]);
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
      const result = await post<{ orderId: string; status: string; message?: string; relayed?: boolean }>("/api/square/callback", payload.current);
      setOrderId(result.orderId);
      if (result.relayed) setReturnTo("/pay");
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
  const cashierHref = `/cashier${orderId ? `?order=${encodeURIComponent(orderId)}` : ""}`;
  return <section className="setup-card"><div className="success-icon">{status === "paid" ? <Check size={32}/> : <CreditCard size={32}/>}</div><h2>{status === "paid" ? "決済を確認しました" : status === "loading" ? "確認しています" : "決済の確認が必要です"}</h2><>{status === "loading" ? <LoadingIndicator description="Squareの決済結果を照合しています…"/> : <p role="status">{message}</p>}</>{status === "error" && <button onClick={verify}>もう一度確認する</button>}{/* 戻り先は両方出す。決済待機から始めた決済なら決済待機を先に（分からないときも迷わず戻れるように）。 */}
    <div className="callback-links">{returnTo === "/pay"
      ? <><Link className="button" href="/pay">決済待機に戻る</Link><Link className="button secondary" href={cashierHref}>受付・お渡しへ</Link></>
      : <><Link className="button secondary" href={cashierHref}>受付・お渡しへ戻る</Link><Link className="button secondary" href="/pay">決済待機へ</Link></>}</div></section>;
}
