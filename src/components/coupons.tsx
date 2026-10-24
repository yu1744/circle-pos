"use client";
import { useCallback, useEffect, useState } from "react";
import { Ticket } from "lucide-react";
import { useOnline } from "@/hooks/use-live";
import { usePermissions } from "@/hooks/use-permissions";
import { usePaging } from "@/hooks/use-paging";
import { businessDate } from "@/lib/orders/domain";
import { COUPON_MAX_COUNT, COUPON_RETENTION_DAYS, couponCondition, couponLabel, couponState, type Coupon } from "@/lib/coupons/domain";
import { CashierNav } from "./section-nav";
import { Keypad, NumericInput, useKeypadEnabled } from "./keypad";
import { Pager } from "./pager";
import { post } from "./session";
import { ConfirmDialog } from "./ui";
import { useDeviceSettings, usePrinterStatus } from "@/hooks/use-printer";
import { printerState } from "@/lib/printer/epson";
import { LotterySettingsPanel } from "./lottery-settings";
import { CampaignPanel } from "./coupon-campaign";
import { SuccessToast, Toast } from "./toast";
import { InfoButton } from "./manual-dialog";
import styles from "./coupons.module.css";

const ROW_HEIGHT = 72;
const FILTERS = [
  { key: "active", label: "未使用" }, { key: "used", label: "使用済み" }, { key: "expired", label: "期限切れ" }, { key: "all", label: "すべて" },
] as const;
type Filter = (typeof FILTERS)[number]["key"];
const time = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);

/**
 * クーポンの発行と一覧。左に一覧（未使用・使用済み・期限切れで分ける）、右に発行の入力。
 * 発行は既定では責任者だけ（権限タブで切り替えられる）。レシートプリンタが使えれば、発行と同時に QR 付きの券を1枚ずつ切って印刷する。
 */
export function CouponManager() {
  const online = useOnline();
  const { staff, can } = usePermissions();
  const keypad = useKeypadEnabled();
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("active");
  // 「発行したクーポン」（手で発行した券の一覧と発行）と「購入時の発券」（注文に自動で付ける券の設定）を切り替える。
  const [view, setView] = useState<"coupons" | "campaign" | "lottery">("coupons");
  const showKeypad = keypad && view !== "lottery";
  const load = useCallback(async () => {
    try { setCoupons((await post<{ coupons: Coupon[] }>("/api/coupons", { action: "list" })).coupons); setError(""); }
    catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const now = Date.now();
  const shown = coupons.filter(c => filter === "all" || couponState(c, now) === filter);
  const paging = usePaging(shown, { itemHeight: ROW_HEIGHT }, filter);
  // 紙詰まり・用紙切れで券が出なかったときに、未使用のクーポンを1枚ずつ印刷し直す。
  const devices = useDeviceSettings(); const printers = usePrinterStatus();
  const printer = devices.printer && printerState(printers, devices.printer, now) === "ok";
  const [reprinting, setReprinting] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  async function reprint(code: string) {
    setReprinting(code); setError(""); setMessage("");
    try { await post("/api/coupons", { action: "reprint", code, staffToken: staff?.token }); setMessage(`${code} を印刷し直しています。`); }
    catch (e) { setError((e as Error).message); }
    finally { setReprinting(null); }
  }
  const counts = Object.fromEntries(FILTERS.map(f => [f.key, f.key === "all" ? coupons.length : coupons.filter(c => couponState(c, now) === f.key).length]));
  return <><CashierNav/>
    <div className={showKeypad ? `keypad-layout ${styles.fit}` : ""}><div className={`keypad-layout-main ${styles.main}`}>
      {error && <Toast key={error} tone="error" onClose={() => setError("")}>{error}</Toast>}
      {message && <Toast key={message} tone="success" onClose={() => setMessage("")} autoHide={6000}>{message}</Toast>}
      <div className="segmented coupon-view" role="radiogroup" aria-label="クーポンの表示">{([["coupons", "発行したクーポン"], ["campaign", "購入時の発券"], ["lottery", "注文時の抽選"]] as const).map(([key, label]) => <button type="button" key={key} role="radio" aria-checked={view === key} className={view === key ? "" : "secondary"} onClick={() => setView(key)}>{label}</button>)}</div>
      {view === "lottery" ? <LotterySettingsPanel token={staff?.token ?? null} allowed={can("couponCampaign")} online={online}/> : view === "campaign" ? <CampaignPanel staffToken={staff?.token ?? null} allowed={can("couponCampaign")} online={online}/> : <div className="management-layout">
        <section className="management-panel">
          <div className="section-title"><h2>発行したクーポン<InfoButton manual="coupons" section="一覧と保管"/></h2><span>{COUPON_RETENTION_DAYS}日後に自動削除</span></div>
          <div className="list-filter coupon-filter" role="radiogroup" aria-label="クーポンの絞り込み">{FILTERS.map(f => <button type="button" key={f.key} role="radio" aria-checked={filter === f.key} className={filter === f.key ? "" : "secondary"} onClick={() => setFilter(f.key)}>{f.label}<b>{counts[f.key]}</b></button>)}</div>
          <div className="coupon-list paged" ref={paging.ref}>{paging.visible.map(c => { const state = couponState(c, now); return <div className={`coupon-row ${state}`} key={c.id}>
            <div><strong>{couponLabel(c)}</strong><small>{c.id}{c.minSubtotal ? ` ／ ¥${c.minSubtotal.toLocaleString("ja-JP")}以上` : ""}{c.note && ` ／ ${c.note}`}</small></div>
            <div><span className={`status ${state === "active" ? "paid" : state === "used" ? "processing" : "unpaid"}`}>{state === "active" ? "未使用" : state === "used" ? "使用済み" : "期限切れ"}</span><small>{state === "used" ? `${c.callNumber ?? ""} ${c.usedAt ? time(c.usedAt) : ""}` : `${c.validUntil.replace(/-/g, "/")} まで`}</small></div>
            {state === "active" && <button type="button" className="secondary coupon-reprint" disabled={!online || !staff || !printer || reprinting === c.id} onClick={() => void reprint(c.id)}>{reprinting === c.id ? "送信中…" : "再印刷"}</button>}
          </div>; })}</div>
          {!loading && !shown.length && <p className="empty">{filter === "active" ? "未使用のクーポンはありません。右の「クーポンを発行」から作れます。" : "該当するクーポンはありません。"}</p>}
          {shown.length > 0 && <Pager page={paging.page} pageCount={paging.pageCount} onPrev={paging.prev} onNext={paging.next}/>}
        </section>
        <IssueForm online={online} ready={!!staff} allowed={can("couponIssue")} printer={printer} staffToken={staff?.token ?? null} onIssued={load}/>
      </div>}
    </div>{showKeypad && <aside className={`keypad-dock ${styles.dock}`}><Keypad><CouponInfo counts={counts}/></Keypad></aside>}</div>
  </>;
}

function IssueForm({ online, ready, allowed, printer, staffToken, onIssued }: { online: boolean; ready: boolean; allowed: boolean; printer: boolean; staffToken: string | null; onIssued: () => void }) {
  const [type, setType] = useState<"amount" | "percent">("amount");
  const [value, setValue] = useState("");
  const [count, setCount] = useState("10");
  const [validUntil, setValidUntil] = useState("");
  const [note, setNote] = useState("");
  const [minimum, setMinimum] = useState("");
  // 率のクーポンの最大割引額（空欄は上限なし）。
  const [maximum, setMaximum] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<number | null>(null);
  useEffect(() => setValidUntil(businessDate(new Date())), []);
  const amount = Number(value), sheets = Number(count);
  const maxDiscount = type === "percent" ? Number(maximum || 0) : 0;
  const label = value ? couponLabel({ type, value: amount, maxDiscount }) : "";
  const valid = amount >= 1 && (type === "amount" || amount <= 100) && sheets >= 1 && sheets <= COUPON_MAX_COUNT && !!validUntil && validUntil >= businessDate(new Date());
  async function issue() {
    setConfirming(false); setBusy(true); setError(""); setResult(null);
    try {
      const r = await post<{ codes: string[]; printed: boolean }>("/api/coupons", { action: "issue", type, value: amount, count: sheets, validUntil, note: note.trim(), minSubtotal: Number(minimum || 0), maxDiscount, staffToken });
      setResult(r.codes.length); setValue(""); onIssued();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <form className="management-panel management-form coupon-form" onSubmit={e => { e.preventDefault(); if (valid) setConfirming(true); }}>
    <h2><Ticket size={20}/> クーポンを発行<InfoButton manual="coupons" section="発行"/></h2>
    <fieldset disabled={busy}>
      <div className="segmented" role="radiogroup" aria-label="割引の種類">{(["amount", "percent"] as const).map(t => <button type="button" key={t} role="radio" aria-checked={type === t} className={type === t ? "" : "secondary"} onClick={() => { setType(t); setValue(""); }}>{t === "amount" ? "金額（円）" : "率（%）"}</button>)}</div>
      <label>{type === "amount" ? "割引額（円）" : "割引率（%）"}<NumericInput label={type === "amount" ? "割引額（円）" : "割引率（%）"} value={value} onChange={setValue} maxLength={type === "amount" ? 6 : 3} autoFocus/></label>
      <label>枚数（{COUPON_MAX_COUNT}枚まで）<NumericInput label="枚数" value={count} onChange={setCount} maxLength={3}/></label>
      {type === "percent" && <label>最大割引額（円・任意）<NumericInput label="最大割引額（円）" value={maximum} onChange={setMaximum} maxLength={7} placeholder="上限なし"/></label>}
      <label>最低購入金額（円・任意）<NumericInput label="最低購入金額（円）" value={minimum} onChange={setMinimum} maxLength={7} placeholder="条件なし"/></label>
      <label>有効期限（この日まで使える）<input type="date" value={validUntil} min={businessDate(new Date())} onChange={e => setValidUntil(e.target.value)} required/></label>
      <label>メモ（任意）<input value={note} maxLength={40} placeholder="例：2日目来場特典" onChange={e => setNote(e.target.value)}/></label>
    </fieldset>
    {type === "percent" && amount > 100 && <p className="button-reason">割引率は100%以下にしてください。</p>}
    {sheets > COUPON_MAX_COUNT && <p className="button-reason">1回に発行できるのは{COUPON_MAX_COUNT}枚までです。</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    {result !== null && <SuccessToast>{result}枚を発行しました。レシートプリンタで印刷しています。</SuccessToast>}
    {!printer && <p className="button-reason">レシートプリンタが使えないため発行できません（券を印刷できないまま発行しないため）。機器設定でプリンタがオンで「接続中」か確かめてください。</p>}
    {!ready ? <p className="button-reason">担当者を設定すると発行できます。</p> : !allowed && <p className="button-reason">クーポンの発行は責任者だけができます。責任者のIDとパスに切り替えてください。</p>}
    <button type="submit" disabled={!online || busy || !valid || !ready || !allowed || !printer}>{busy ? "発行しています…" : label ? `${label}を${sheets || 0}枚発行して印刷` : "クーポンを発行して印刷"}</button>
    <ConfirmDialog open={confirming} title={`${label} × ${sheets}枚を発行しますか？`} confirmLabel="発行する" busy={busy} compact onCancel={() => setConfirming(false)} onConfirm={() => void issue()}>
      <p>有効期限 {validUntil.replace(/-/g, "/")} まで{note && `（${note}）`}。1枚ごとに1回だけ使えます。</p>
      {Number(minimum) > 0 && <p>{couponCondition({ minSubtotal: Number(minimum) })}（割引前の合計で判定）。</p>}
      {maxDiscount > 0 && <p>割引は1回につき最大 ¥{maxDiscount.toLocaleString("ja-JP")} までです。</p>}
      <p>メニュー管理で「クーポンの対象外」にした商品は割り引きません。</p>
      <p>発行は操作ログに残ります。</p>
    </ConfirmDialog>
  </form>;
}

function CouponInfo({ counts }: { counts: Record<string, number> }) {
  return <>
    <h3>クーポン</h3>
    <dl className="info-list">
      <div className="strong"><dt>未使用</dt><dd>{counts.active}枚</dd></div>
      <div><dt>使用済み</dt><dd>{counts.used}枚</dd></div>
      <div><dt>期限切れ</dt><dd>{counts.expired}枚</dd></div>
    </dl>
    <p className="info-note">受付・会計で「番号札の QR → クーポンの QR」の順に読み取ると使えます。</p>
  </>;
}
