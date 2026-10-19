"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLive, useOnline } from "@/hooks/use-live";
import { loadSessionEvents, useRecentSessions, useRegisterSession, useRegisterState } from "@/hooks/use-register";
import { DENOMINATIONS, MAX_PIECES, countCash, expectedCash, sessionCsv } from "@/lib/register/domain";
import { downloadCsv } from "@/lib/csv";
import { printElement } from "@/lib/print";
import { Printer, Download } from "lucide-react";
import { useCurrentStaff } from "@/hooks/use-staff";
import { post } from "./session";
import { CashierNav } from "./section-nav";
import { Keypad, NumericInput, useKeypadEnabled } from "./keypad";
import { ConfirmDialog, Dialog, yen } from "./ui";
import { Pager } from "./pager";
import { usePaging } from "@/hooks/use-paging";
import type { RegisterEvent, RegisterSession } from "@/types/order";

const time = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);
const signed = (amount: number) => amount === 0 ? yen(0) : `${amount > 0 ? "+" : "−"}${yen(Math.abs(amount))}`;
const EVENT_LABEL: Record<RegisterEvent["type"], string> = { open: "レジ開け", "pay-in": "入金", "pay-out": "出金", check: "点検", close: "精算", refund: "会計取消（返金）" };
const emptyCount = () => Object.fromEntries(DENOMINATIONS.map(d => [String(d), 0]));

/**
 * 送信ごとに requestId を固定し、成功するまで同じIDで再送する。
 * 通信が切れて結果が分からないときに押し直しても、入出金や精算が二重に記録されない。
 */
function useSubmit() {
  const { staff, isManager } = useCurrentStaff();
  const requestId = useRef(crypto.randomUUID());
  const guard = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit<T>(path: string, data: object): Promise<T | null> {
    if (guard.current) return null;
    guard.current = true; setBusy(true); setError("");
    try { const result = await post<T>(path, { ...data, requestId: requestId.current, staffToken: staff?.token }); requestId.current = crypto.randomUUID(); return result; }
    catch (e) { setError((e as Error).message); return null; }
    finally { guard.current = false; setBusy(false); }
  }
  return { submit, busy, error, ready: !!staff, isManager };
}

type View = "open" | "movement" | "check" | "close" | "events" | "history";
const VIEW_LABEL: Record<View, string> = { open: "レジ開け", movement: "入出金", check: "点検", close: "精算", events: "この営業の記録", history: "精算履歴" };

/**
 * レジ点検・精算。1画面に収めるため、操作ごとにタブで分ける（営業中：入出金・点検・精算・記録・履歴／準備中：レジ開け・履歴）。
 */
export function RegisterManager() {
  const online = useOnline();
  const state = useRegisterState();
  const { session, events } = useRegisterSession(state.data?.sessionId);
  const history = useRecentSessions();
  const isOpen = !!state.data?.sessionId;
  const views: View[] = isOpen ? ["movement", "check", "close", "events", "history"] : ["open", "history"];
  const [view, setView] = useState<View>("check");
  const [report, setReport] = useState<RegisterSession | null>(null);
  // 営業が始まった・締まったときは、その状態の最初の操作のタブに切り替える。
  useEffect(() => { setView(isOpen ? "check" : "open"); }, [isOpen]);
  const current = views.includes(view) ? view : views[0];
  // テンキーを出せる幅のときだけ右に場所を取る。出せないときは本文を全幅にする。
  const keypad = useKeypadEnabled();
  return <><CashierNav/>
    <div className={keypad ? "keypad-layout" : ""}><div className="keypad-layout-main register-main">
    {state.error && <p className="alert" role="alert">{state.error}</p>}
    {state.loading ? <p className="empty" role="status">レジの状態を確認しています…</p> : isOpen && !session ? <p className="empty" role="status">営業データを読み込んでいます…</p> : <>
      <div className="register-tabs" role="tablist" aria-label="レジの操作">
        {!isOpen && <span className="pill">準備中</span>}
        {views.map(v => <button type="button" key={v} role="tab" aria-selected={current === v} className={current === v ? "" : "secondary"} onClick={() => setView(v)}>{VIEW_LABEL[v]}</button>)}
      </div>
      {current === "open" && <OpenForm defaultFloat={state.data?.lastCarryOver ?? 0} online={online} onDone={() => setReport(null)}/>}
      {current === "movement" && session && <MovementForm online={online} session={session} keypad={keypad}/>}
      {current === "check" && session && <CheckForm online={online} expected={expectedCash(session)}/>}
      {current === "close" && session && <CloseForm online={online} session={session} onDone={r => { setReport(r); setView("history"); }}/>}
      {current === "events" && <EventList events={events}/>}
      {current === "history" && <History sessions={history} onOpen={setReport}/>}
    </>}
    <Dialog open={!!report} title="精算レポート" wide onClose={() => setReport(null)}>
      {report && <div className="report-print"><ReportActions session={report}/><SessionReport session={report}/></div>}
      <div className="modal-actions single"><button type="button" onClick={() => setReport(null)}>閉じる</button></div>
    </Dialog>
  </div>{keypad && <aside className="keypad-dock"><Keypad>{session ? <SessionInfo session={session}/> : <ClosedInfo carryOver={state.data?.lastCarryOver ?? 0} last={history[0]}/>}</Keypad></aside>}</div></>;
}

/** 金種の枚数を数える欄（左）と、結果・確定ボタン（右）の2列。 */
function CountLayout({ title, note, count, onChange, children }: { title: string; note?: string; count: Record<string, number>; onChange: (value: Record<string, number>) => void; children: ReactNode }) {
  return <div className="management-panel register-view register-count">
    <div className="register-count-main">
      <h2>{title}</h2>
      {note && <p className="register-note-line">{note}</p>}
      <DenominationInput value={count} onChange={onChange}/>
    </div>
    <div className="register-count-side">{children}</div>
  </div>;
}

function OpenForm({ defaultFloat, online, onDone }: { defaultFloat: number; online: boolean; onDone: () => void }) {
  const [count, setCount] = useState(emptyCount);
  const { submit, busy, error, ready } = useSubmit();
  const total = countCash(count);
  // 0円のレジ開けは打ち忘れのことが多いので、確認を挟んでから送る。
  const [confirmZero, setConfirmZero] = useState(false);
  const open = async () => { if (await submit("/api/register/open", { denominations: count })) onDone(); };
  return <CountLayout title="レジ開け" note="ドロアの釣銭を金種ごとに数えて入力します。" count={count} onChange={setCount}>
    <dl className="register-diff stacked"><div className="strong"><dt>釣銭準備金</dt><dd>{yen(total)}</dd></div><div><dt>前回の繰越準備金</dt><dd>{yen(defaultFloat)}</dd></div><div className={total !== defaultFloat ? "mismatch" : ""}><dt>差額</dt><dd>{signed(total - defaultFloat)}</dd></div></dl>
    {total === 0 ? <p className="alert" role="status">釣銭準備金が0円です。</p>
      : total !== defaultFloat && <p className="alert" role="status">前回の精算で残した額と違います。数え直すか、差額の理由を確認してください。</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    {/* 押せない理由を必ず出す。理由が見えないと、入力内容（0円など）のせいだと誤解されるため。 */}
    {!ready ? <p className="button-reason">担当者を設定するとレジ開けできます。</p> : !online && <p className="button-reason">オフラインのためレジ開けできません。</p>}
    <button className="register-submit" disabled={!online || busy || !ready} onClick={() => { if (total === 0) setConfirmZero(true); else void open(); }}>{busy ? "処理中…" : total === 0 ? "0円でレジ開けする" : "レジ開けする"}</button>
    <ConfirmDialog open={confirmZero} title="釣銭準備金0円でレジ開けしますか？" confirmLabel="0円でレジ開けする" cancelLabel="数え直す" busy={busy}
      onCancel={() => setConfirmZero(false)} onConfirm={async () => { setConfirmZero(false); await open(); }}>
      <p>金種の枚数がすべて0です。ドロアに釣銭を入れていない場合だけ、このままレジ開けしてください。</p>
    </ConfirmDialog>
  </CountLayout>;
}

function Summary({ session }: { session: RegisterSession }) {
  return <dl className="register-diff stacked">
    <div className="strong"><dt>理論在高（現金）</dt><dd>{yen(expectedCash(session))}</dd></div>
    <div><dt>入金／出金</dt><dd>{yen(session.payIn)}／−{yen(session.payOut)}</dd></div>
  </dl>;
}

function MovementForm({ online, session, keypad }: { online: boolean; session: RegisterSession; keypad: boolean }) {
  const [type, setType] = useState<"pay-in" | "pay-out">("pay-in");
  const [amount, setAmount] = useState(""); const [reason, setReason] = useState("");
  const { submit, busy, error, ready, isManager } = useSubmit();
  const value = Number(amount); const valid = Number.isSafeInteger(value) && value >= 1 && reason.trim() !== "";
  return <form className="management-panel management-form register-view register-movement" onSubmit={async e => { e.preventDefault(); if (await submit("/api/register/movement", { type, amount: value, reason: reason.trim() })) { setAmount(""); setReason(""); } }}>
    <h2>入出金</h2>
    <p className="register-note-line">両替・釣銭の補充・小口の支払いなど、売上以外の現金の出し入れを記録します。</p>
    <div className="segmented" role="radiogroup" aria-label="入出金の種類">{(["pay-in", "pay-out"] as const).map(t => <button type="button" key={t} role="radio" aria-checked={type === t} className={type === t ? "" : "secondary"} onClick={() => setType(t)}>{EVENT_LABEL[t]}</button>)}</div>
    <label>金額<NumericInput label={`${EVENT_LABEL[type]}の金額`} value={amount} onChange={setAmount} maxLength={7} autoFocus/></label>
    <label>理由<input value={reason} maxLength={200} onChange={e => setReason(e.target.value)} placeholder="例：釣銭の補充"/></label>
    {!keypad && <Summary session={session}/>}
    {error && <p className="alert" role="alert">{error}</p>}
    <Reason ready={ready} isManager={isManager} manager action="入出金を記録"/>
    <button disabled={!online || busy || !valid || !ready || !isManager}>{busy ? "記録中…" : `${EVENT_LABEL[type]}を記録`}</button>
  </form>;
}

/** 金種の枚数。1画面に収めるため5行×2列の格子にする。 */
function DenominationInput({ value, onChange }: { value: Record<string, number>; onChange: (value: Record<string, number>) => void }) {
  return <div className="denom-grid">
    {DENOMINATIONS.map((d, i) => <label key={d} className="denom-cell">
      <span className="denom-name">{yen(d)}</span>
      <NumericInput label={`${yen(d)}の枚数`} maxLength={3} value={value[String(d)] ? String(value[String(d)]) : ""} placeholder="0" autoFocus={i === 0}
        onChange={v => onChange({ ...value, [String(d)]: Math.min(Number(v || 0), MAX_PIECES) })}/>
      <span className="denom-amount">{yen(d * (value[String(d)] || 0))}</span>
    </label>)}
    <div className="denom-total"><span>合計（1金種999枚まで）</span><strong>{yen(countCash(value))}</strong></div>
  </div>;
}

function CheckForm({ online, expected }: { online: boolean; expected: number }) {
  const [count, setCount] = useState(emptyCount);
  const [result, setResult] = useState<RegisterEvent | null>(null);
  const { submit, busy, error, ready } = useSubmit();
  return <CountLayout title="点検（中間点検）" note="現金を数えて理論在高との差を確かめます。売上は締めません。" count={count} onChange={value => { setCount(value); setResult(null); }}>
    <Difference counted={countCash(count)} expected={expected}/>
    {result && <p className={result.difference ? "alert" : "success-message"} role="status">点検を記録しました（過不足 {signed(result.difference ?? 0)}）。</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    <Reason ready={ready} isManager action="点検を記録"/>
    <button className="register-submit" disabled={!online || busy || !ready} onClick={async () => { const r = await submit<RegisterEvent>("/api/register/check", { denominations: count }); if (r) { setResult(r); setCount(emptyCount()); } }}>{busy ? "記録中…" : "点検を記録"}</button>
  </CountLayout>;
}

function Difference({ counted, expected }: { counted: number; expected: number }) {
  const difference = counted - expected;
  return <dl className="register-diff stacked"><div><dt>実現金残高</dt><dd>{yen(counted)}</dd></div><div><dt>理論在高</dt><dd>{yen(expected)}</dd></div><div className={difference ? "mismatch strong" : "strong"}><dt>過不足</dt><dd>{signed(difference)}</dd></div></dl>;
}

function CloseForm({ online, session, onDone }: { online: boolean; session: RegisterSession; onDone: (session: RegisterSession) => void }) {
  const [count, setCount] = useState(emptyCount);
  const [carry, setCarry] = useState(String(session.openingFloat));
  const [confirming, setConfirming] = useState(false);
  const { submit, busy, error, ready, isManager } = useSubmit();
  const counted = countCash(count), expected = expectedCash(session);
  // 呼出番号は次の営業で A-01 から振り直すため、未完了の注文を残すと番号が重なる。
  const pending = useLive("orders");
  const carryOver = Number(carry); const valid = carry !== "" && Number.isSafeInteger(carryOver) && carryOver >= 0 && carryOver <= counted;
  return <CountLayout title="精算（レジ締め）" note="精算後は会計とセルフ注文が止まり、金額は修正できません。" count={count} onChange={setCount}>
    {pending.data.length > 0 && <p className="alert" role="status">受け渡し前の注文が {pending.data.length} 件あります（{pending.data.slice(0, 3).map(o => o.callNumber).join("・")}{pending.data.length > 3 ? " ほか" : ""}）。次の営業は呼出番号が A-01 から始まります。</p>}
    <Difference counted={counted} expected={expected}/>
    <label className="register-field">繰越準備金（ドロアに残す額）<NumericInput label="繰越準備金" value={carry} onChange={setCarry} maxLength={8}/></label>
    <p className="register-deposit">銀行預入金<strong>{valid ? yen(counted - carryOver) : "—"}</strong></p>
    {!valid && counted > 0 && <p className="button-reason">繰越準備金は実現金残高（{yen(counted)}）以下にしてください。</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    <Reason ready={ready} isManager={isManager} manager action="精算"/>
    <button className="register-submit" disabled={!online || busy || !valid || !ready || !isManager} onClick={() => setConfirming(true)}>{busy ? "精算中…" : "精算する"}</button>
    <ConfirmDialog open={confirming} title="精算して営業を締めますか？" confirmLabel="精算する" busy={busy}
      onCancel={() => setConfirming(false)}
      onConfirm={async () => { setConfirming(false); const r = await submit<RegisterSession>("/api/register/close", { denominations: count, carryOver }); if (r) onDone(r); }}>
      <p>実現金残高 {yen(counted)} ／ 過不足 <strong>{signed(counted - expected)}</strong></p>
      <p>繰越準備金 {yen(carryOver)} ／ 銀行預入金 {yen(counted - carryOver)}</p>
      <p>精算後は会計とセルフ注文が止まります。再開するにはレジ開けが必要です。</p>
    </ConfirmDialog>
  </CountLayout>;
}

/** この営業の記録。行の高さをそろえてページ送りにする。 */
function EventList({ events }: { events: RegisterEvent[] }) {
  const paging = usePaging(events, { itemHeight: 60 });
  return <section className="management-panel register-view register-list">
    <div className="register-row register-head"><span>時刻</span><span>内容</span><span>担当者</span><span>金額</span><span>過不足</span></div>
    <div className="register-rows" ref={paging.ref}>{!events.length ? <p className="empty">まだ記録はありません。</p> : paging.visible.map(e => <div key={e.id} className="register-row">
      <span>{time(e.createdAt)}</span>
      <span><b>{EVENT_LABEL[e.type]}</b>{(e.reason || e.callNumber) && <small className="register-note">{[e.callNumber, e.reason].filter(Boolean).join(" ／ ")}</small>}</span>
      <span>{e.staffName ?? "—"}</span>
      <span>{e.type === "pay-out" || e.type === "refund" ? `−${yen(e.amount)}` : yen(e.amount)}</span>
      <span className={e.difference ? "mismatch" : ""}>{e.difference === undefined ? "" : signed(e.difference)}</span>
    </div>)}</div>
    {events.length > 0 && <Pager page={paging.page} pageCount={paging.pageCount} onPrev={paging.prev} onNext={paging.next}/>}
  </section>;
}

function SessionReport({ session }: { session: RegisterSession }) {
  const rows: [string, string][] = [
    ["営業時間", `${time(session.openedAt)} 〜 ${session.closedAt ? time(session.closedAt) : ""}`],
    ["担当者（レジ開け／精算）", `${session.openedStaffName ?? "—"} ／ ${session.closedStaffName ?? "—"}`],
    ["釣銭準備金", yen(session.openingFloat)], ["現金売上", yen(session.cashSales)], ["入金", yen(session.payIn)], ["出金", `−${yen(session.payOut)}`], ["現金返金", `−${yen(session.cashRefunds)}`],
    ["理論在高", yen(session.expected ?? expectedCash(session))], ["実現金残高", yen(session.counted ?? 0)], ["過不足", signed(session.difference ?? 0)],
    ["繰越準備金", yen(session.carryOver ?? 0)], ["銀行預入金", yen(session.deposit ?? 0)],
    ["Square売上", yen(session.squareSales)], ["売上合計", yen(session.cashSales + session.squareSales - session.cashRefunds)], ["会計件数", `${session.salesCount}件`], ["取消件数", `${session.refundCount}件`],
  ];
  return <table className="management-table"><tbody>{rows.map(([label, value]) => <tr key={label}><th>{label}</th><td>{value}</td></tr>)}</tbody></table>;
}

/** 精算履歴。行を押すと精算レポート（印刷・CSV付き）をダイアログで開く。 */
function History({ sessions, onOpen }: { sessions: RegisterSession[]; onOpen: (session: RegisterSession) => void }) {
  const paging = usePaging(sessions, { itemHeight: 60 });
  return <section className="management-panel register-view register-list">
    <div className="register-row history register-head"><span>営業時間</span><span>精算の担当者</span><span>売上合計</span><span>過不足</span></div>
    <div className="register-rows" ref={paging.ref}>{!sessions.length ? <p className="empty">まだ精算の記録はありません。</p> : paging.visible.map(s => <button type="button" key={s.id} className="register-row history" onClick={() => onOpen(s)}>
      <span>{time(s.openedAt)} 〜 {s.closedAt ? time(s.closedAt) : ""}</span>
      <span>{s.closedStaffName ?? "—"}</span>
      <span>{yen(s.cashSales + s.squareSales - s.cashRefunds)}</span>
      <span className={s.difference ? "mismatch" : ""}>{signed(s.difference ?? 0)}</span>
    </button>)}</div>
    {sessions.length > 0 && <Pager page={paging.page} pageCount={paging.pageCount} onPrev={paging.prev} onNext={paging.next}/>}
  </section>;
}

/**
 * 精算レポートの印刷とCSV。印刷はこのレポートだけを紙に出す（ほかの部分は印刷用CSSで隠す）。
 */
function ReportActions({ session }: { session: RegisterSession }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(session.openedAt);
  // 印刷するのはレポートの枠（.report-print）だけ。
  function print() { const report = ref.current?.closest(".report-print") as HTMLElement | null; if (report) printElement(report); }
  return <div className="report-actions" ref={ref}>
    <button type="button" className="secondary" onClick={print}><Printer size={18}/>印刷</button>
    <button type="button" className="secondary" disabled={busy} onClick={async () => {
      setBusy(true); setError("");
      try { downloadCsv(sessionCsv(session, await loadSessionEvents(session.id)), `register-${day}-${session.id.slice(0, 8)}.csv`); }
      catch (e) { setError(`記録を読み込めませんでした（${(e as Error).message}）。`); }
      finally { setBusy(false); }
    }}><Download size={18}/>{busy ? "作成中…" : "CSV出力"}</button>
    {error && <p className="alert" role="alert">{error}</p>}
  </div>;
}

/** ボタンを押せない理由。担当者が未設定・責任者でない、を同じ形で出す。 */
function Reason({ ready, isManager, manager = false, action }: { ready: boolean; isManager: boolean; manager?: boolean; action: string }) {
  if (!ready) return <p className="button-reason">担当者が未設定です。画面上部の「IDとパスを入力」で担当者を設定すると{action}できます。</p>;
  if (manager && !isManager) return <p className="button-reason">{action}は責任者だけができます。責任者のIDとパスに切り替えてください。</p>;
  return null;
}

/** テンキーの上に出す、現在の営業の数字。点検・精算の入力中に理論在高を見比べられるようにする。 */
function SessionInfo({ session }: { session: RegisterSession }) {
  return <>
    <h3>現在の営業（{time(session.openedAt)} から）</h3>
    <dl className="info-list">
      <div className="strong"><dt>理論在高（現金）</dt><dd>{yen(expectedCash(session))}</dd></div>
      <div><dt>釣銭準備金</dt><dd>{yen(session.openingFloat)}</dd></div>
      <div><dt>現金売上</dt><dd>{yen(session.cashSales)}</dd></div>
      <div><dt>入金／出金</dt><dd>{yen(session.payIn)}／−{yen(session.payOut)}</dd></div>
      <div className={session.cashRefunds ? "warn" : ""}><dt>現金返金</dt><dd>−{yen(session.cashRefunds)}</dd></div>
      <div><dt>Square売上</dt><dd>{yen(session.squareSales)}</dd></div>
      <div><dt>会計件数</dt><dd>{session.salesCount}件</dd></div>
    </dl>
  </>;
}
/** 準備中のときは、レジ開けで数える額の目安（前回の繰越準備金）と前回の精算結果を出す。 */
function ClosedInfo({ carryOver, last }: { carryOver: number; last?: RegisterSession }) {
  return <>
    <h3>レジ開けの目安</h3>
    <dl className="info-list">
      <div className="strong"><dt>前回の繰越準備金</dt><dd>{yen(carryOver)}</dd></div>
      {last && <>
        <div><dt>前回の精算</dt><dd>{last.closedAt ? time(last.closedAt) : "—"}</dd></div>
        <div className={last.difference ? "warn" : ""}><dt>前回の過不足</dt><dd>{signed(last.difference ?? 0)}</dd></div>
        <div><dt>前回の売上合計</dt><dd>{yen(last.cashSales + last.squareSales - last.cashRefunds)}</dd></div>
      </>}
    </dl>
  </>;
}
