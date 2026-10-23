"use client";
import { useEffect, useRef, useState } from "react";
import { Printer, QrCode } from "lucide-react";
import { usePermissions } from "@/hooks/use-permissions";
import { useOnline } from "@/hooks/use-live";
import { useDeviceSettings, usePrinterStatus } from "@/hooks/use-printer";
import { useLastScan, useQrScanner } from "@/hooks/use-qr";
import { callNumberFromQr, orderIdFromQr, type DeviceSettings } from "@/lib/devices/domain";
import { couponCodeFromQr } from "@/lib/coupons/domain";
import { printerState } from "@/lib/printer/epson";
import { post } from "./session";
import { CashierNav } from "./section-nav";
import { PRINTER_LABEL } from "./ui";
import { Toast } from "./toast";
import { InfoButton } from "./manual-dialog";

const time = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(at);

/**
 * 機器設定。レシートプリンタと QR リーダーの接続を確かめ、つながらないときは使わない設定に切り替える。
 * 設定は全端末に効くので、切り替えは既定では責任者だけができる（権限タブで切り替えられる。サーバーで確認する）。
 * Square は決済のたびに Square アプリへ切り替わるため、ここからは接続を確かめられない。
 */
export function DeviceSettingsManager() {
  const settings = useDeviceSettings();
  const printers = usePrinterStatus();
  const { staff, can } = usePermissions();
  const allowed = can("deviceSettings");
  const online = useOnline();
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const guard = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 5_000); return () => clearInterval(timer); }, []);
  async function request(path: string, data: object, done: string) {
    if (guard.current) return;
    guard.current = true; setBusy(true); setError(""); setMessage("");
    try { await post(path, data); setMessage(done); }
    catch (e) { setError((e as Error).message); }
    finally { guard.current = false; setBusy(false); }
  }
  const save = (next: Partial<DeviceSettings>, done: string) => request("/api/settings/devices", { printer: settings.printer, qrReader: settings.qrReader, ...next, staffToken: staff?.token }, done);
  const canChange = online && !busy && allowed && !settings.loading;
  const reason = !staff ? "担当者を設定すると切り替えられます。" : !allowed ? "機器の使用・不使用は全端末に効くため、責任者だけが切り替えられます。" : !online ? "オフラインのため切り替えられません。" : "";
  const state = printerState(printers, settings.printer, now);
  return <><CashierNav/>
    {error && <Toast key={error} tone="error" onClose={() => setError("")}>{error}</Toast>}
    {message && <Toast key={message} tone="success" onClose={() => setMessage("")} autoHide={6000}>{message}</Toast>}
    <div className="management-layout devices-layout">
      <section className="management-panel device-panel">
        <h2><Printer size={20}/>レシートプリンタ<InfoButton manual="devices" section="接続の確認"/></h2>
        <p className="device-note">番号札・領収書・精算レポートを印刷します（セルフ注文のそばのプリンタに出ます）。</p>
        <Switch label="レシートプリンタを使う" checked={settings.printer} disabled={!canChange} onChange={value => save({ printer: value }, value ? "レシートプリンタをオンにしました。" : "レシートプリンタをオフにしました。")}/>
        <p className="device-note">{settings.printer ? "オフにすると、番号札は印刷せず、領収書・精算レポートはこの端末の印刷（AirPrint など）で出します。" : "番号札は印刷しません。領収書・精算レポートはこの端末の印刷（AirPrint など）で出します。"}</p>
        <p className={`device-state ${state === "ok" ? "ok" : state === "off" ? "off" : "bad"}`} role="status">状態：{PRINTER_LABEL[state]}{state === "none" && "（プリンタから一度も問い合わせがありません。プリンタの Server Direct Print の設定を確認してください）"}{state === "stale" && "（問い合わせが途絶えています。電源・ネットワークを確認してください）"}{state === "error" && "（用紙・カバーを確認してください）"}</p>
        {/* 項目ごとに1行にする（1行にまとめると、項目名が折り返して揃わない）。プリンタが複数あるときだけ名前の行を出す。 */}
        {printers.map(p => <dl className="info-list device-info" key={p.id}>
          {printers.length > 1 && <div className="device-info-name"><dt>{p.id === "default" ? "プリンタ" : p.id}</dt></div>}
          <div><dt>最終問い合わせ</dt><dd>{time(p.lastSeenAt)}</dd></div>
          <div><dt>印刷待ち</dt><dd>{p.waiting ?? 0}件</dd></div>
          {p.lastError && p.lastErrorAt && <div className="warn"><dt>直近のエラー</dt><dd>{p.lastError}（{time(p.lastErrorAt)}）</dd></div>}
        </dl>)}
        <button type="button" className="secondary device-action" disabled={!online || busy || !settings.printer || !printers.length} onClick={() => request("/api/printer/print", { kind: "test" }, "テスト印刷を予約しました。数秒で紙が出なければ、プリンタを確認してください。")}><Printer size={18}/>テスト印刷</button>
      </section>
      <section className="management-panel device-panel">
        <h2><QrCode size={20}/>QRリーダー（レジ）<InfoButton manual="devices" section="接続の確認"/></h2>
        <p className="device-note">番号札の QR を受付・会計の画面で読み取ると、その注文が選ばれます。</p>
        <Switch label="QRリーダーを使う" checked={settings.qrReader} disabled={!canChange} onChange={value => save({ qrReader: value }, value ? "QRリーダーをオンにしました。" : "QRリーダーをオフにしました。")}/>
        <p className="device-note">{settings.qrReader ? "オフにすると、会計画面で読み取りを受け付けません（番号札の QR はお客様の待ち状況の確認にも使うので、印刷は続けます）。" : "会計画面で読み取りを受け付けません。注文は呼出番号で検索してください。"}</p>
        {settings.qrReader && <ScanTest/>}
      </section>
      <section className="management-panel device-panel">
        <h2>Square</h2>
        <p className="device-note">決済のたびに Square アプリへ切り替わるため、この画面からは接続を確かめられません。カードリーダーの接続は Square アプリで確認してください。</p>
      </section>
    </div>
    {reason && <p className="button-reason">{reason}</p>}
  </>;
}

/** 読み取りテスト。iPad では接続を確かめられないので、実際に読ませて結果を見る。 */
function ScanTest() {
  const last = useLastScan();
  useQrScanner(() => undefined);
  const orderId = last ? orderIdFromQr(last.text) : null;
  const number = last ? callNumberFromQr(last.text) : null;
  const label = number === null ? "" : `A-${String(number).padStart(2, "0")}`;
  const coupon = last ? couponCodeFromQr(last.text) : null;
  return <div className="scan-test" aria-live="polite">
    <p><b>読み取りテスト</b>：この画面のまま、番号札の QR を読み取ってください。</p>
    {last ? <p className={orderId || number !== null || coupon ? "device-state ok" : "device-state bad"}>{time(last.at)} に読み取り（この端末）：{coupon ? `クーポンの QR です（${coupon}）` : orderId ? `番号札の QR です${label ? `（呼出番号 ${label}）` : ""}` : number !== null ? `呼出番号（${label}）の QR です` : `番号札・呼出番号の QR ではありません（${last.text.slice(0, 40)}）`}</p>
      : <p className="device-state off">この端末ではまだ読み取っていません。</p>}
    <p className="device-note">カーソルがどこにあっても読み取れます。何も出ないときは、リーダーと端末の接続（Bluetooth のペアリング・USB ケーブル）と、リーダーが読み取り後に Enter を送る設定になっているかを確認してください。文字が化けるときは、リーダーのキーボード配列の設定を端末（日本語キーボード／英語キーボード）に合わせてください。</p>
  </div>;
}

function Switch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: (value: boolean) => void }) {
  return <div className="segmented" role="radiogroup" aria-label={label}>
    {[true, false].map(value => <button type="button" key={String(value)} role="radio" aria-checked={checked === value} className={checked === value ? "" : "secondary"} disabled={disabled} onClick={() => { if (checked !== value) onChange(value); }}>{value ? "オン（使う）" : "オフ"}</button>)}
  </div>;
}
