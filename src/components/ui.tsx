"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { signOut } from "firebase/auth";
import { LayoutGrid, LogOut, ReceiptText, Wifi, WifiOff } from "lucide-react";
import { useOnline } from "@/hooks/use-live";
import { firebaseClient } from "@/lib/firebase/client";
import { useSession } from "./session";

export const yen = (amount: number) => new Intl.NumberFormat("ja-JP", { style: "currency", currency: "JPY" }).format(amount);
export function Clock() {
  const [time, setTime] = useState("");
  useEffect(() => {
    const update = () => setTime(new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" }).format(new Date()));
    update(); const timer = setInterval(update, 1000); return () => clearInterval(timer);
  }, []);
  return <time className="clock">{time || "—:—"}</time>;
}
/** 誤操作を防ぐため、ログアウトは必ず確認をはさむ。未ログインの画面には出さない。 */
function SignOut() {
  const session = useSession();
  const [confirming, setConfirming] = useState(false);
  if (!session.user) return null;
  return <>
    <button type="button" className="topbar-action" onClick={() => setConfirming(true)}><LogOut size={18}/><span>ログアウト</span></button>
    <ConfirmDialog open={confirming} title="ログアウトしますか？" confirmLabel="ログアウト"
      onCancel={() => setConfirming(false)}
      onConfirm={() => { setConfirming(false); void signOut(firebaseClient().auth); }}>
      <p>この端末（{session.role || "権限なし"}）のログインを解除します。</p>
      <p>続けて使うには、スタッフがもう一度ログインしてください。</p>
    </ConfirmDialog>
  </>;
}
/**
 * 画面全体はビューポートに固定する。`fill` の画面は中の要素が個別にスクロールし、それ以外は本文だけがスクロールする。
 * `customerFacing` はお客様が触る画面。他の画面へ移動されないよう端末メニューへのリンクを出さない。
 */
export function Shell({ title, subtitle, children, monitor = false, fill = false, customerFacing = false }: { title: string; subtitle: string; children: ReactNode; monitor?: boolean; fill?: boolean; customerFacing?: boolean }) {
  const online = useOnline();
  return <div className={monitor ? "app monitor-app" : "app"}>
    <header className="topbar"><div className="brand"><span className="brand-icon"><ReceiptText size={22}/></span><span>Circle <b>POS</b></span><span className="store-name">そらカフェ</span></div><div className="topbar-right"><span className={`connection ${online ? "" : "offline"}`}>{online ? <Wifi size={15}/> : <WifiOff size={15}/>}<span>{online ? "接続中" : "オフライン"}</span></span><Clock/><div className="topbar-actions">{!monitor && !customerFacing && <a className="topbar-action" href="/" aria-label="端末メニュー"><LayoutGrid size={18}/><span>メニュー</span></a>}<SignOut/></div></div></header>
    {!online && <div className="network-warning" role="alert">接続が切れています。操作を止めて、接続の復旧をお待ちください。</div>}
    <main className="main"><div className="page-heading"><h1>{title}</h1><span className="screen-label">{subtitle}</span></div><div className={fill ? "page-body fill" : "page-body"}>{children}</div></main>
  </div>;
}
export function LiveStatus({ loading, error, fresh }: { loading: boolean; error: string; fresh: boolean }) {
  if (error) return <p className="alert" role="alert">{error}</p>;
  if (loading) return <p className="empty" role="status">注文データを読み込んでいます…</p>;
  if (!fresh) return <p className="alert" role="status">サーバーとの同期を待っています。表示が最新でない可能性があります。</p>;
  return null;
}
export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="empty"><h2>{title}</h2><p>{children}</p></div>;
}
/** window.confirm の代わりに使う確認ダイアログ。背景の操作とEscでの取り消しはdialog要素に任せる。 */
export function ConfirmDialog({ open, title, confirmLabel, cancelLabel = "やめる", busy = false, onConfirm, onCancel, children }:
  { open: boolean; title: string; confirmLabel: string; cancelLabel?: string; busy?: boolean; onConfirm: () => void; onCancel: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog className="modal" ref={ref} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}
    onClick={event => { if (event.target === ref.current && !busy) onCancel(); }}>
    <div className="modal-body">
      <h2 id={titleId}>{title}</h2>
      <div className="modal-text">{children}</div>
      <div className="modal-actions">
        <button type="button" className="secondary" disabled={busy} onClick={onCancel}>{cancelLabel}</button>
        <button type="button" disabled={busy} onClick={onConfirm}>{busy ? "更新中…" : confirmLabel}</button>
      </div>
    </div>
  </dialog>;
}
export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => { const update = () => setNow(Date.now()); update(); const timer = setInterval(update, 30_000); return () => clearInterval(timer); }, [since]);
  return <span>{Math.max(0, Math.floor((now - since) / 60_000))}分前</span>;
}
