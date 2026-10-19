"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { signOut } from "firebase/auth";
import { CircleHelp, LayoutGrid, LogOut, ReceiptText, WifiOff, X } from "lucide-react";
import { useOnline } from "@/hooks/use-live";
import { useRegisterState } from "@/hooks/use-register";
import { KeypadProvider } from "./keypad";
import { MANUALS, MANUAL_ORDER, type Manual, type ManualKey } from "@/lib/manual";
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
/** 営業中かどうかと営業日。ログイン中のスタッフ画面だけに出す（未ログインではレジの状態を読めない）。 */
function RegisterStatus() {
  const session = useSession();
  if (!session.user || !session.role) return null;
  return <RegisterStatusBadge/>;
}
function RegisterStatusBadge() {
  const state = useRegisterState();
  if (state.loading || state.error) return null;
  const openedAt = state.data?.openedAt;
  if (!state.data?.sessionId) return <span className="register-status closed">準備中</span>;
  const day = openedAt ? new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", weekday: "short" }).format(openedAt) : "";
  const at = openedAt ? new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" }).format(openedAt) : "";
  return <span className="register-status open"><b>営業中</b>{day && <span>営業日 {day}・{at} レジ開け</span>}</span>;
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
 * `manual` を渡すと上部バーに「使い方」を出す。お客様が触る画面と呼出表示には出さない（一覧ページ /manual で読める）。
 * `tabbed` の画面は本文の先頭のタブが見出しを兼ねるので、見出しの行を出さない（見出しは読み上げ用にだけ残す）。
 * 呼出表示（monitor）も、番号の表示を大きくするため見出しの行を出さない。
 */
export function Shell({ title, subtitle, children, monitor = false, fill = false, customerFacing = false, manual, tabbed = false }: { title: string; subtitle: string; children: ReactNode; monitor?: boolean; fill?: boolean; customerFacing?: boolean; manual?: ManualKey; tabbed?: boolean }) {
  const online = useOnline();
  const [manualOpen, setManualOpen] = useState(false);
  const showManual = manual && !monitor && !customerFacing;
  return <div className={monitor ? "app monitor-app" : "app"}>
    <header className="topbar"><div className="brand"><span className="brand-icon"><ReceiptText size={22}/></span><b>POS</b></div><div className="topbar-right">{showManual && <RegisterStatus/>}{!online && <span className="connection offline"><WifiOff size={15}/><span>オフライン</span></span>}<Clock/><div className="topbar-actions">{showManual && <button type="button" className="topbar-action" onClick={() => setManualOpen(true)}><CircleHelp size={18}/><span>使い方</span></button>}{!monitor && !customerFacing && <a className="topbar-action" href="/" aria-label="端末メニュー"><LayoutGrid size={18}/><span>メニュー</span></a>}<SignOut/></div></div></header>
    {!online && <div className="network-warning" role="alert">接続が切れています。操作を止めて、接続の復旧をお待ちください。</div>}
    <KeypadProvider><main className={tabbed ? "main tabbed" : "main"}>{tabbed || monitor ? <h1 className="sr-only">{title}</h1> : <div className="page-heading"><h1>{title}</h1><span className="screen-label">{subtitle}</span></div>}<div className={fill ? "page-body fill" : "page-body"}>{children}</div></main></KeypadProvider>
    {showManual && <ManualDialog open={manualOpen} initial={manual} onClose={() => setManualOpen(false)}/>}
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
export function ConfirmDialog({ open, title, confirmLabel, cancelLabel = "やめる", busy = false, confirmDisabled = false, hideCancel = false, onConfirm, onCancel, children }:
  { open: boolean; title: string; confirmLabel: string; cancelLabel?: string; busy?: boolean; confirmDisabled?: boolean; hideCancel?: boolean; onConfirm: () => void; onCancel: () => void; children: ReactNode }) {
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
      {/* 中身は開いている間だけ描画する。開くたびに入力欄が初期状態（最初の欄が入力先）から始まるようにするため。 */}
      <div className="modal-text">{open && children}</div>
      <div className={`modal-actions ${hideCancel ? "single" : ""}`}>
        {!hideCancel && <button type="button" className="secondary" disabled={busy} onClick={onCancel}>{cancelLabel}</button>}
        <button type="button" disabled={busy || confirmDisabled} onClick={onConfirm}>{busy ? "更新中…" : confirmLabel}</button>
      </div>
    </div>
  </dialog>;
}
export function ManualContent({ manual, headingLevel = 3 }: { manual: Manual; headingLevel?: 2 | 3 }) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return <div className="manual-content">
    <p className="manual-account">使用アカウント：{manual.account}</p>
    {manual.sections.map(section => <section key={section.heading}><Heading>{section.heading}</Heading><ol>{section.steps.map(step => <li key={step}>{step}</li>)}</ol></section>)}
  </div>;
}
/** 操作中の画面の上に重ねて読む。閉じるとそのまま操作に戻れる。 */
function ManualDialog({ open, initial, onClose }: { open: boolean; initial: ManualKey; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // ほかの画面の使い方も、タブを移らずにこのダイアログの中で切り替えて読む。開くたびに今の画面の使い方から始める。
  const [key, setKey] = useState(initial);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) { setKey(initial); dialog.showModal(); }
    if (!open && dialog.open) dialog.close();
  }, [open, initial]);
  const manual = MANUALS[key];
  return <dialog className="modal manual-modal" ref={ref} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === ref.current) onClose(); }}>
    <div className="modal-body">
      <div className="manual-modal-head"><h2 id={titleId}>使い方：{manual.title}</h2><button type="button" className="text-button" aria-label="閉じる" onClick={onClose}><X size={22}/></button></div>
      <nav className="manual-switch" aria-label="ほかの画面の使い方">{MANUAL_ORDER.map(k => <button type="button" key={k} className={k === key ? "" : "secondary"} aria-pressed={k === key} onClick={() => { setKey(k); ref.current?.querySelector(".manual-scroll")?.scrollTo({ top: 0 }); }}>{MANUALS[k].title}</button>)}</nav>
      <div className="manual-scroll"><ManualContent manual={manual}/></div>
      <div className="manual-modal-foot"><button type="button" onClick={onClose}>閉じる</button></div>
    </div>
  </dialog>;
}
/** 確認ボタンの形に合わない中身（領収書など）を出すダイアログ。閉じるボタンは中身側で用意する。 */
export function Dialog({ open, title, onClose, wide = false, children }: { open: boolean; title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog className={`modal ${wide ? "modal-wide" : ""}`} ref={ref} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === ref.current) onClose(); }}>
    <div className="modal-body"><h2 id={titleId}>{title}</h2>{open && children}</div>
  </dialog>;
}
export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => { const update = () => setNow(Date.now()); update(); const timer = setInterval(update, 30_000); return () => clearInterval(timer); }, [since]);
  return <span>{Math.max(0, Math.floor((now - since) / 60_000))}分前</span>;
}
