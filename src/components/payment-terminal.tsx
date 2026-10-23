"use client";
import { useEffect, useRef, useState } from "react";
import { CreditCard, Smartphone, Volume2 } from "lucide-react";
import { playSound, unlockSound, useSoundUnlock } from "@/lib/sound";
import { useOnline } from "@/hooks/use-live";
import { useWaitingRelays } from "@/hooks/use-payment-relay";
import { RELAY_WAIT_MS, SQUARE_RETURN_KEY, squarePlatform } from "@/lib/square/protocol";
import { post } from "./session";
import { useNow, yen } from "./ui";
import { useSquarePlatform } from "@/hooks/use-square-platform";

/**
 * スマホの「決済待機」画面。PC の受付・会計で「Squareで決済（スマホへ送る）」を押すと、ここに呼出番号と金額が出る。
 * 「Squareで決済」を1回押すと、この端末で Square POS アプリが開く。決済が終わると、この画面に戻る。
 * 待っている間は画面が消えないようにする（対応しているブラウザだけ）。
 */
export function PaymentTerminal() {
  const platform = useSquarePlatform();
  if (!platform) return <section className="pay-terminal pay-waiting">
    <Smartphone size={44} aria-hidden="true"/>
    <h2>スマートフォン・タブレットで開いてください</h2>
    <p>決済待機は、Square POS アプリを利用できる iPhone・iPad・Android 専用です。</p>
    <a className="button secondary" href="/">端末メニューへ戻る</a>
  </section>;
  return <SupportedPaymentTerminal/>;
}

function SupportedPaymentTerminal() {
  const relays = useWaitingRelays();
  const online = useOnline();
  const now = useNow(5_000);
  const waiting = relays.data.filter(r => !now || now - r.createdAt <= RELAY_WAIT_MS);
  const relay = waiting[0];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useWakeLock();
  // 依頼が届いたら音でも知らせる。ブラウザは一度触れるまで音を出させないので、鳴らせない間は案内を出す。
  const soundReady = useSoundUnlock();
  // 新しい依頼が届いたら音と振動で知らせる（振動は対応している端末だけ）。
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (!relay || seen.current === relay.id) return;
    seen.current = relay.id; setError("");
    playSound("relay");
    navigator.vibrate?.([120, 80, 120]);
  }, [relay]);
  async function start() {
    if (!relay) return;
    const platform = squarePlatform();
    if (!platform) { setError("この端末では Square POS アプリを開けません。Square POS アプリを入れた iPhone・iPad・Android で開いてください。"); return; }
    setBusy(true); setError("");
    try {
      const result = await post<{ url: string }>(`/api/payment-relays/${relay.id}/start`, { platform });
      try { localStorage.setItem(SQUARE_RETURN_KEY, "/pay"); } catch { /* 戻り先を覚えられなくても、決済はできる */ }
      window.location.href = result.url;
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function cancel() {
    if (!relay) return;
    setBusy(true); setError("");
    try { await post(`/api/payment-relays/${relay.id}/cancel`, {}); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  if (!relay) return <section className="pay-terminal pay-waiting" aria-live="polite">
    <span className="pay-waiting-mark" aria-hidden="true"><Smartphone size={44} strokeWidth={1.6}/></span>
    <h2>決済待機中</h2>
    <p>PC の受付・会計で「Squareで決済（スマホへ送る）」を押すと、ここにお会計が表示されます。</p>
    <p className="fine-print">この画面を開いたままにしてください。{relays.error || (!online ? "接続が切れています。" : "")}</p>
    {!soundReady && <button type="button" className="secondary pay-sound" onClick={() => { unlockSound(); window.setTimeout(() => playSound("relay"), 80); }}><Volume2 size={18}/>タップして音を有効にする</button>}
  </section>;
  return <section className="pay-terminal pay-request" aria-live="assertive">
    <p className="eyebrow">Square 決済の依頼{relay.staffName && `（担当：${relay.staffName}）`}</p>
    <h2 className="fuda">{relay.callNumber}</h2>
    <strong className="pay-amount">{yen(relay.amount)}</strong>
    <ul className="pay-items">{relay.items.map(item => <li key={item.name}><span>{item.name}</span><b>× {item.quantity}</b></li>)}</ul>
    {error && <p className="alert" role="alert">{error}</p>}
    <button type="button" className="pay-start" disabled={busy || !online} onClick={() => void start()}><CreditCard size={24}/>{busy ? "Square を開いています…" : "Squareで決済"}</button>
    {/* PC で別の注文に切り替えたなど、この依頼を使わないときはスマホから取り消せる。 */}
    <button type="button" className="secondary pay-cancel" disabled={busy || !online} onClick={() => void cancel()}>この依頼を取り消す</button>
    {waiting.length > 1 && <p className="fine-print">ほかに {waiting.length - 1} 件の依頼が待っています。</p>}
  </section>;
}

/** 待機中に画面が消えないようにする。画面を開き直したら取り直す。 */
export function useWakeLock() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const request = async () => {
      try { lock = await (navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen") ?? null; } catch { lock = null; }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void request(); };
    void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => { document.removeEventListener("visibilitychange", onVisible); void lock?.release().catch(() => undefined); };
  }, []);
}
