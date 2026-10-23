"use client";
import { LoadingIndicator } from "./loading-indicator";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { signOut } from "firebase/auth";
import { CircleHelp, LayoutGrid, LogOut, Printer, QrCode, WifiOff, X } from "lucide-react";
import { useOnline } from "@/hooks/use-live";
import { useRegisterState } from "@/hooks/use-register";
import { useDeviceSettings, usePrinterStatus } from "@/hooks/use-printer";
import { useLastScan } from "@/hooks/use-qr";
import { printerState } from "@/lib/printer/epson";
import { KeypadProvider } from "./keypad";
import { MANUALS, MANUAL_ORDER, manualImage, type Manual, type ManualKey } from "@/lib/manual";
import { firebaseClient } from "@/lib/firebase/client";
import { StaffExit } from "./staff-exit";
import { StoreBrand } from "./store-brand";
import { Toast } from "./toast";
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
/** 周辺機器の状態。プリンタの状態を読める受付・会計の画面だけに出し、押すと機器設定を開く。 */
function DeviceStatus() {
  const session = useSession();
  if (session.role !== "cashier" && session.role !== "admin") return null;
  return <DeviceStatusBadges/>;
}
export const PRINTER_LABEL = { off: "オフ", none: "未接続", stale: "未接続", error: "エラー", ok: "接続中" } as const;
export const clockTime = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" }).format(at);
function DeviceStatusBadges() {
  const settings = useDeviceSettings();
  const printers = usePrinterStatus();
  const scan = useLastScan();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 10_000); return () => clearInterval(timer); }, []);
  if (settings.loading) return null;
  const printer = printerState(printers, settings.printer, now);
  const tone = printer === "ok" ? "ok" : printer === "off" ? "off" : "bad";
  return <a className="device-status" href="/devices" aria-label="機器設定">
    <span className={`device-badge ${tone}`}><Printer size={15}/><span>プリンタ </span>{PRINTER_LABEL[printer]}</span>
    {/* iPad では QR リーダーの接続を確かめられないので、最後に読み取った時刻を出す。 */}
    <span className={`device-badge ${settings.qrReader ? "info" : "off"}`}><QrCode size={15}/><span>QR </span>{!settings.qrReader ? "オフ" : scan ? `${clockTime(scan.at)} 読取` : "未読取"}</span>
  </a>;
}
/** 誤操作を防ぐため、ログアウトは必ず確認をはさむ。未ログインの画面には出さない。 */
function SignOut() {
  const session = useSession();
  const [confirming, setConfirming] = useState(false);
  if (!session.user) return null;
  return <>
    <button type="button" className="topbar-action" aria-label="ログアウト" onClick={() => setConfirming(true)}><LogOut size={18}/><span>ログアウト</span></button>
    <ConfirmDialog open={confirming} title="ログアウトしますか？" confirmLabel="ログアウト" compact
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
    {!monitor && <header className={monitor || customerFacing ? "topbar compact" : "topbar"}><StoreBrand/><div className="topbar-right">{showManual && <DeviceStatus/>}{showManual && <RegisterStatus/>}{!online && <span className="connection offline"><WifiOff size={15}/><span>オフライン</span></span>}<Clock/><div className="topbar-actions">{showManual && <button type="button" className="topbar-action" aria-label="使い方" onClick={() => setManualOpen(true)}><CircleHelp size={18}/><span>使い方</span></button>}{!monitor && !customerFacing && <a className="topbar-action" href="/" aria-label="端末メニュー"><LayoutGrid size={18}/><span>メニュー</span></a>}{/* お客様に見える端末は、ログアウトの代わりに「従業員」（ID とパスを確かめてから端末メニューへ戻る・ログアウト）。 */}{monitor || customerFacing ? <StaffExit/> : <SignOut/>}</div></div></header>}
    {!online && <div className="network-warning" role="alert">接続が切れています。操作を止めて、接続の復旧をお待ちください。</div>}
    <KeypadProvider><main className={tabbed ? "main tabbed" : "main"}>{tabbed || monitor ? <h1 className="sr-only">{title}</h1> : <div className="page-heading"><h1>{title}</h1><span className="screen-label">{subtitle}</span></div>}<div className={fill ? "page-body fill" : "page-body"}>{children}</div></main></KeypadProvider>
    {showManual && <ManualDialog open={manualOpen} initial={manual} onClose={() => setManualOpen(false)}/>}
  </div>;
}
export function LiveStatus({ loading, error, fresh, loadingMessage = "注文データを読み込んでいます…" }: { loading: boolean; error: string; fresh: boolean; loadingMessage?: string }) {
  // 同期のエラー・遅れは右上に出す（一覧の高さを削らない）。
  if (error) return <Toast tone="error">{error}</Toast>;
  if (loading) return <LoadingIndicator description={loadingMessage}/>;
  if (!fresh) return <Toast tone="warning">サーバーとの同期を待っています。表示が最新でない可能性があります。</Toast>;
  return null;
}
export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="empty"><h2>{title}</h2><p>{children}</p></div>;
}
/** window.confirm の代わりに使う確認ダイアログ。背景の操作とEscでの取り消しはdialog要素に任せる。 */
/** `compact` は文だけの短い確認に使う。入力欄やテンキーのあるダイアログと違い、中身の高さに合わせて小さく出す。 */
export function ConfirmDialog({ open, title, confirmLabel, cancelLabel = "やめる", busy = false, confirmDisabled = false, hideCancel = false, compact = false, onConfirm, onCancel, children }:
  { open: boolean; title: string; confirmLabel: string; cancelLabel?: string; busy?: boolean; confirmDisabled?: boolean; hideCancel?: boolean; compact?: boolean; onConfirm: () => void; onCancel: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog className={`modal ${compact ? "modal-compact" : ""}`} ref={ref} aria-labelledby={titleId}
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
export function ManualContent({ manual, manualKey, headingLevel = 3 }: { manual: Manual; manualKey: ManualKey; headingLevel?: 2 | 3 }) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return <div className="manual-content">
    <p className="manual-account">使用アカウント：{manual.account}</p>
    {manual.sections.map(section => { const image = manualImage(manualKey, section.heading); return <section key={section.heading} className={image ? "with-image" : ""}>
      <Heading>{section.heading}</Heading>
      <div className="manual-section-body">
        <ol>{section.steps.map(step => <li key={step}>{step}</li>)}</ol>
        {/* 画像を作っていないときは出さない。 */}
        {image && <img src={image} alt={`${manual.title}：${section.heading}の画面`} loading="lazy" onError={event => { event.currentTarget.hidden = true; }}/>}
      </div>
    </section>; })}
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
      <div className="manual-scroll"><ManualContent manual={manual} manualKey={key}/></div>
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
/** 現在時刻。interval ごとに更新する（経過時間の表示や、待ち時間の長い伝票の色分けに使う）。サーバーの描画と合わせるため、表示されるまでは 0。 */
export function useNow(interval = 30_000) {
  const [now, setNow] = useState(0);
  useEffect(() => { const update = () => setNow(Date.now()); update(); const timer = setInterval(update, interval); return () => clearInterval(timer); }, [interval]);
  return now;
}
/** 経過時間。60分を超えたら「1時間5分」のように時間で表す（分だけだと桁が増えて読みにくい）。 */
export function elapsedLabel(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes}分`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours}時間${minutes % 60}分` : `${hours}時間`;
}
export function Elapsed({ since }: { since: number }) {
  const now = useNow();
  const ms = now ? now - since : 0;
  return <span>{ms < 60_000 ? "たった今" : `${elapsedLabel(ms)}前`}</span>;
}
