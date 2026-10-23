"use client";
import { SuccessToast, Toast } from "./toast";
import { LoadingIndicator } from "./loading-indicator";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLive, useOnline } from "@/hooks/use-live";
import { loadSessionEvents, useRecentSessions, useRegisterSession, useRegisterState } from "@/hooks/use-register";
import { DENOMINATIONS, MAX_PIECES, checkRows, closeBlockers, closeReceiptRows, countCash, expectedCash, sessionCsv } from "@/lib/register/domain";
import { downloadCsv } from "@/lib/csv";
import { printElement } from "@/lib/print";
import { Printer, Download, Check, CircleHelp, TriangleAlert } from "lucide-react";
import { CHECK_GUIDE, CLOSE_GUIDE, type Guide } from "@/lib/register/guide";
import { usePermissions } from "@/hooks/use-permissions";
import type { PermissionKey } from "@/lib/permissions/domain";
import { useDeviceSettings, usePrinterStatus } from "@/hooks/use-printer";
import { post } from "./session";
import { CashierNav } from "./section-nav";
import { Keypad, NumericInput, useKeypadEnabled } from "./keypad";
import { ConfirmDialog, Dialog, yen } from "./ui";
import { Pager } from "./pager";
import { RecordConfirmDialog } from "./register-confirm";
import { InfoButton } from "./manual-dialog";
import { usePaging } from "@/hooks/use-paging";
import type { Order, RegisterEvent, RegisterSession } from "@/types/order";

const time = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);
const signed = (amount: number) => amount === 0 ? yen(0) : `${amount > 0 ? "+" : "−"}${yen(Math.abs(amount))}`;
const EVENT_LABEL: Record<RegisterEvent["type"], string> = { open: "レジ開け", "pay-in": "入金", "pay-out": "出金", check: "点検", close: "精算", refund: "会計取消（返金）" };
const emptyCount = () => Object.fromEntries(DENOMINATIONS.map(d => [String(d), 0]));

/**
 * 送信ごとに requestId を固定し、成功するまで同じIDで再送する。
 * 通信が切れて結果が分からないときに押し直しても、入出金や精算が二重に記録されない。
 * permission を渡すと、その操作を今の担当者ができるか（allowed。権限タブの設定とサーバーの判定に合わせる）も返す。
 */
function useSubmit(permission?: PermissionKey) {
  const { staff, can } = usePermissions();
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
  return { submit, busy, error, ready: !!staff, allowed: permission ? can(permission) : !!staff };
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
  // 精算直後は printed（レシートプリンタに送ったか）が付く。精算履歴から開いたときは付かない。
  const [report, setReport] = useState<(RegisterSession & Printed) | null>(null);
  // 営業が始まった・締まったときは、その状態の最初の操作のタブに切り替える。
  useEffect(() => { setView(isOpen ? "check" : "open"); }, [isOpen]);
  const current = views.includes(view) ? view : views[0];
  // テンキーを出せる幅のときだけ右に場所を取る。出せないときは本文を全幅にする。
  const keypad = useKeypadEnabled();
  return <><CashierNav/>
    <div className={keypad ? "keypad-layout" : ""}><div className="keypad-layout-main register-main">
    {state.error && <p className="alert" role="alert">{state.error}</p>}
    {state.loading ? <LoadingIndicator description="レジの状態を確認しています…"/> : isOpen && !session ? <LoadingIndicator description="営業データを読み込んでいます…"/> : <>
      <div className="register-tabs" role="tablist" aria-label="レジの操作">
        {!isOpen && <span className="pill">準備中</span>}
        {views.map(v => <button type="button" key={v} role="tab" aria-selected={current === v} className={current === v ? "" : "secondary"} onClick={() => setView(v)}>{VIEW_LABEL[v]}</button>)}
      </div>
      {current === "open" && <OpenForm defaultFloat={state.data?.lastCarryOver ?? 0} online={online} onDone={() => setReport(null)}/>}
      {current === "movement" && session && <MovementForm online={online} session={session} keypad={keypad}/>}
      {current === "check" && session && <CheckForm online={online} session={session}/>}
      {current === "close" && session && <CloseForm online={online} session={session} onDone={r => { setReport(r); setView("history"); }}/>}
      {current === "events" && <EventList events={events}/>}
      {current === "history" && <History sessions={history} onOpen={setReport}/>}
    </>}
    <Dialog open={!!report} title="精算レポート" wide onClose={() => setReport(null)}>
      {report && <div className="report-print"><ReportActions session={report} printed={report.printed}/><SessionReport session={report}/></div>}
      <div className="modal-actions single"><button type="button" onClick={() => setReport(null)}>閉じる</button></div>
    </Dialog>
  </div>{keypad && <aside className="keypad-dock"><Keypad>{session ? <SessionInfo session={session}/> : <ClosedInfo carryOver={state.data?.lastCarryOver ?? 0} last={history[0]}/>}</Keypad></aside>}</div></>;
}

/** 金種の枚数を数える欄（左）と、結果・確定ボタン（右）の2列。 */
/**
 * 手順の表示。点検・精算は順番のある作業なので、番号付きで今どこにいるかを1行で示す。
 * done は手順ごとに済んだかどうか。済んでいない最初の手順を「いまの手順」にする。warn は差が出ているなど注意が要る手順。
 */
function StepGuide({ guide, done, warn = [] }: { guide: Guide; done: boolean[]; warn?: boolean[] }) {
  const [open, setOpen] = useState(false);
  const current = done.findIndex(d => !d);
  return <div className="step-guide">
    <ol aria-label="手順">{guide.steps.map((step, i) => { const state = warn[i] ? "warn" : done[i] ? "done" : i === current ? "current" : "todo"; return <li key={step.label} className={state} aria-current={i === current ? "step" : undefined} title={step.label}>
      <span aria-hidden="true">{state === "done" ? <Check size={13} strokeWidth={3}/> : state === "warn" ? <TriangleAlert size={13} strokeWidth={2.5}/> : i + 1}</span>{/* 1行に収めるため、名前はいまの手順だけ見せる（ほかは読み上げ用。注意が要る手順は赤い印で示す） */}<span className={i === current ? "" : "sr-only"}>{step.label}{state === "warn" && <span className="sr-only">（要確認）</span>}</span>
    </li>; })}</ol>
    <button type="button" className="text-button step-guide-open" onClick={() => setOpen(true)}><CircleHelp size={18}/>手順を見る</button>
    <Dialog open={open} title={guide.title} onClose={() => setOpen(false)} wide>
      <div className="guide-scroll">
        <p className="guide-intro">{guide.intro}</p>
        <ol className="guide-steps">{guide.steps.map((step, i) => <li key={step.label} className={i === current ? "current" : ""}><h3>{step.title}{i === current && <small>いまの手順</small>}</h3><ul>{step.body.map(line => <li key={line}>{line}</li>)}</ul></li>)}</ol>
        {guide.trouble && <section className="guide-trouble"><h3>{guide.trouble.title}</h3><ol>{guide.trouble.body.map(line => <li key={line}>{line}</li>)}</ol></section>}
      </div>
      <div className="modal-actions single"><button type="button" onClick={() => setOpen(false)}>閉じる</button></div>
    </Dialog>
  </div>;
}

/** 金種を数える画面の見出し → 使い方の節（ⓘ で開く場所）。 */
const COUNT_SECTION: Record<string, string> = { "レジ開け": "レジ開け", "点検（中間締め）": "点検（中間点検）", "精算（レジ締め）": "精算（レジ締め）" };
function CountLayout({ title, note, guide, count, onChange, children }: { title: string; note?: string; guide?: ReactNode; count: Record<string, number>; onChange: (value: Record<string, number>) => void; children: ReactNode }) {
  return <div className="management-panel register-view register-count">
    <div className="register-count-main">
      <h2>{title}<InfoButton manual="register" section={COUNT_SECTION[title]} label={title}/></h2>
      {guide ?? (note && <p className="register-note-line">{note}</p>)}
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
  // 前の営業の受け渡し前の注文が残っていたら、先に片付けてもらう（サーバーでもレジ開けを拒否する）。
  const pending = useLive("orders");
  const blockers = closeBlockers(pending.data);
  if (pending.loading) return <div className="management-panel register-view"><LoadingIndicator description="受け渡し前の注文を確認しています…"/></div>;
  if (blockers.total) return <CloseChecklist blockers={blockers} online={online && pending.fresh} action="レジ開け"/>;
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
  const { submit, busy, error, ready, allowed } = useSubmit("registerMovement");
  const value = Number(amount); const valid = Number.isSafeInteger(value) && value >= 1 && reason.trim() !== "";
  return <form className="management-panel management-form register-view register-movement" onSubmit={async e => { e.preventDefault(); if (await submit("/api/register/movement", { type, amount: value, reason: reason.trim() })) { setAmount(""); setReason(""); } }}>
    <h2>入出金<InfoButton manual="register" section="入出金"/></h2>
    <p className="register-note-line">両替・釣銭の補充・小口の支払いなど、売上以外の現金の出し入れを記録します。</p>
    <div className="segmented" role="radiogroup" aria-label="入出金の種類">{(["pay-in", "pay-out"] as const).map(t => <button type="button" key={t} role="radio" aria-checked={type === t} className={type === t ? "" : "secondary"} onClick={() => setType(t)}>{EVENT_LABEL[t]}</button>)}</div>
    <label>金額<NumericInput label={`${EVENT_LABEL[type]}の金額`} value={amount} onChange={setAmount} maxLength={7} autoFocus/></label>
    <label>理由<input value={reason} maxLength={200} onChange={e => setReason(e.target.value)} placeholder="例：釣銭の補充"/></label>
    {!keypad && <Summary session={session}/>}
    {error && <p className="alert" role="alert">{error}</p>}
    <Reason ready={ready} allowed={allowed} action="入出金を記録"/>
    <button disabled={!online || busy || !valid || !ready || !allowed}>{busy ? "記録中…" : `${EVENT_LABEL[type]}を記録`}</button>
  </form>;
}

/** 金種の枚数。1画面に収めるため5行×2列の格子にする。 */
function DenominationInput({ value, onChange }: { value: Record<string, number>; onChange: (value: Record<string, number>) => void }) {
  return <div className="denom-grid">
    {/* 「¥10,000 × [枚数] 枚 ＝ 金額」と左から式として読めるようにし、金種ごとに枠で区切る（隣の列の数字とつながって見えないように）。 */}
    {DENOMINATIONS.map((d, i) => { const pieces = value[String(d)] || 0; return <label key={d} className={`denom-cell ${pieces ? "counted" : ""}`}>
      <span className="denom-name">{yen(d)}</span>
      <span className="denom-op" aria-hidden="true">×</span>
      <NumericInput label={`${yen(d)}の枚数`} maxLength={3} value={pieces ? String(pieces) : ""} placeholder="0" autoFocus={i === 0}
        onChange={v => onChange({ ...value, [String(d)]: Math.min(Number(v || 0), MAX_PIECES) })}/>
      <span className="denom-unit" aria-hidden="true">枚</span>
      <span className="denom-amount"><span aria-hidden="true">＝</span>{yen(d * pieces)}</span>
    </label>; })}
    <div className="denom-total"><span>合計（1金種999枚まで）</span><strong>{yen(countCash(value))}</strong></div>
  </div>;
}

/** 点検・精算の結果。printed はサーバーがレシートプリンタに印刷を予約したかどうか。 */
type Printed = { printed?: boolean };
function CheckForm({ online, session }: { online: boolean; session: RegisterSession }) {
  const [count, setCount] = useState(emptyCount);
  const [result, setResult] = useState<(RegisterEvent & Printed) | null>(null);
  const [notice, setNotice] = useState(false);
  // 記録までの確認。過不足があるときは「mismatch」（数え直しを促す）→「confirm」（記録する内容の確認）の2回、ないときは「confirm」だけ。
  const [step, setStep] = useState<"idle" | "mismatch" | "confirm">("idle");
  const [reportOpen, setReportOpen] = useState(false);
  const { submit, busy, error, ready } = useSubmit();
  const counted = countCash(count), expected = expectedCash(session);
  const record = async () => {
    setStep("idle");
    const r = await submit<RegisterEvent & Printed>("/api/register/check", { denominations: count });
    if (r) { setResult(r); setNotice(true); setCount(emptyCount()); setReportOpen(true); }
  };
  return <CountLayout title="点検（中間締め）" guide={<StepGuide guide={CHECK_GUIDE} done={[counted > 0 || !!result, counted > 0 || !!result, !!result]} warn={[false, counted > 0 && counted !== expected, false]}/>} count={count} onChange={value => { setCount(value); setResult(null); }}>
    <Difference counted={counted} expected={expected}/>
    {result && notice && <Toast tone={result.difference ? "warning" : "success"} onClose={() => setNotice(false)} autoHide={result.difference ? undefined : 6000}>点検を記録しました（過不足 {signed(result.difference ?? 0)}）。<button type="button" className="text-button" onClick={() => setReportOpen(true)}>点検レポート</button></Toast>}
    {error && <p className="alert" role="alert">{error}</p>}
    <Reason ready={ready} action="点検を記録"/>
    {/* 過不足があるときは、記録する前に数え直しを促す。どちらの場合も、最後に記録する内容を確かめてから送る。 */}
    <button className="register-submit" disabled={!online || busy || !ready} onClick={() => setStep(counted !== expected ? "mismatch" : "confirm")}>{busy ? "記録中…" : "点検を記録"}</button>
    <MismatchDialog open={step === "mismatch"} action="記録" busy={busy} cash={{ counted, expected }} onCancel={() => setStep("idle")} onConfirm={() => setStep("confirm")}/>
    <RecordConfirmDialog open={step === "confirm"} action="点検" busy={busy} cash={{ counted, expected }} onCancel={() => setStep("idle")} onConfirm={() => void record()}/>
    <ReceiptDialog open={reportOpen && !!result} title="点検レポート" rows={result ? checkRows(session, result) : []} printed={!!result?.printed} onClose={() => setReportOpen(false)}/>
  </CountLayout>;
}

/**
 * 過不足（現金・Square）があるときの確認。「数え直す」を既定にし、原因の確かめ方を添える。
 * 差があっても記録・精算はできる（差額は記録とレポートに残る）。「このまま〜する」を選ぶと、記録する内容の確認に進む（すぐには送らない）。
 */
function MismatchDialog({ open, action, busy, cash, square, onCancel, onConfirm }: { open: boolean; action: "記録" | "精算"; busy: boolean; cash: { counted: number; expected: number }; square?: { reported: number; recorded: number } | null; onCancel: () => void; onConfirm: () => void }) {
  const cashDiff = cash.counted - cash.expected, squareDiff = square ? square.reported - square.recorded : 0;
  return <ConfirmDialog open={open} title={`過不足があります。このまま${action}しますか？`} confirmLabel={`このまま${action}する`} cancelLabel="数え直す" busy={busy} compact onCancel={onCancel} onConfirm={onConfirm}>
    {cashDiff !== 0 && <dl className="register-diff mismatch-summary"><div><dt>実現金残高</dt><dd>{yen(cash.counted)}</dd></div><div><dt>理論在高</dt><dd>{yen(cash.expected)}</dd></div><div className="mismatch strong"><dt>過不足</dt><dd>{signed(cashDiff)}</dd></div></dl>}
    {square && squareDiff !== 0 && <dl className="register-diff mismatch-summary"><div><dt>Squareアプリ</dt><dd>{yen(square.reported)}</dd></div><div><dt>システム</dt><dd>{yen(square.recorded)}</dd></div><div className="mismatch strong"><dt>Square差額</dt><dd>{signed(squareDiff)}</dd></div></dl>}
    <p>まず数え直してください。合わないときは、入出金・返金の記録漏れとお釣りの渡し間違いを確かめます（「手順を見る」に確かめ方があります）。原因が分からなければ、このまま{action}して責任者に報告してください。差額は記録とレポートに残ります。</p>
  </ConfirmDialog>;
}

/**
 * 点検・精算のレポート。サーバーがレシートプリンタに送ったときはその旨を出し、送れなかったとき（プリンタがオフ・未接続）は
 * この端末の印刷（AirPrint など）で出せるようにする。
 */
function ReceiptDialog({ open, title, rows, printed, onClose, children }: { open: boolean; title: string; rows: [string, string][]; printed: boolean; onClose: () => void; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  return <Dialog open={open} title={title} wide onClose={onClose}>
    <div className="report-print" ref={ref}>
      <div className="report-actions">
        {printed ? <SuccessToast>レシートプリンタで印刷しました。</SuccessToast> : <p className="alert" role="status">レシートプリンタが使えないため印刷していません。必要なら端末から印刷してください。</p>}
        <button type="button" className="secondary" onClick={() => { if (ref.current) printElement(ref.current); }}><Printer size={18}/>端末で印刷</button>
        {children}
      </div>
      <table className="management-table"><tbody>{rows.map(([label, value], i) => <tr key={`${label}-${i}`}><th>{label}</th><td>{value}</td></tr>)}</tbody></table>
    </div>
    <div className="modal-actions single"><button type="button" onClick={onClose}>閉じる</button></div>
  </Dialog>;
}

function Difference({ counted, expected }: { counted: number; expected: number }) {
  const difference = counted - expected;
  return <dl className="register-diff stacked"><div><dt>実現金残高</dt><dd>{yen(counted)}</dd></div><div><dt>理論在高</dt><dd>{yen(expected)}</dd></div><div className={difference ? "mismatch strong" : "strong"}><dt>過不足</dt><dd>{signed(difference)}</dd></div></dl>;
}

function CloseForm({ online, session, onDone }: { online: boolean; session: RegisterSession; onDone: (session: RegisterSession & Printed) => void }) {
  const [count, setCount] = useState(emptyCount);
  const [carry, setCarry] = useState(String(session.openingFloat));
  // 点検と同じく、過不足があるときは数え直しの確認のあとに、記録する内容の確認を出す。
  const [step, setStep] = useState<"idle" | "mismatch" | "confirm">("idle");
  const [squareText, setSquareText] = useState("");
  const { submit, busy, error, ready, allowed } = useSubmit("registerClose");
  const counted = countCash(count), expected = expectedCash(session);
  // 受け渡し前の注文が残っている間は、現金を数えても後の会計で変わるので、先にその注文を片付けてもらう（サーバーでも精算を拒否する）。
  const pending = useLive("orders");
  const blockers = closeBlockers(pending.data);
  const carryOver = Number(carry); const valid = carry !== "" && Number.isSafeInteger(carryOver) && carryOver >= 0 && carryOver <= counted;
  if (pending.loading) return <div className="management-panel register-view"><LoadingIndicator description="受け渡し前の注文を確認しています…"/></div>;
  if (blockers.total) return <CloseChecklist blockers={blockers} online={online && pending.fresh}/>;
  // Square アプリで確かめた売上。Square 売上がある営業では必須、ない営業では入れたときだけ照合する。
  const squareRequired = session.squareSales > 0;
  const squareReported = squareText === "" ? null : Number(squareText);
  const squareDifference = squareReported === null ? null : squareReported - session.squareSales;
  const squareReady = !squareRequired || squareReported !== null;
  // 現金の過不足か Square の差額があるときは、確認画面で数え直しを促す。
  const mismatch = counted !== expected || !!squareDifference;
  const square = squareReported === null ? null : { reported: squareReported, recorded: session.squareSales };
  const close = async () => { setStep("idle"); const r = await submit<RegisterSession & Printed>("/api/register/close", { denominations: count, carryOver, squareReported }); if (r) onDone(r); };
  return <CountLayout title="精算（レジ締め）" guide={<StepGuide guide={CLOSE_GUIDE} done={[true, squareReported !== null || !squareRequired, counted > 0, counted > 0, counted > 0 && valid, false]} warn={[false, !!squareDifference, false, counted > 0 && counted !== expected, false, false]}/>} count={count} onChange={setCount}>
    {pending.error && <p className="alert" role="alert">{pending.error}</p>}
    <div className="square-reconcile">
      <label className="register-field">Squareアプリの売上{squareRequired ? "" : "（任意）"}<NumericInput label="Squareアプリの売上" value={squareText} onChange={setSquareText} maxLength={8} placeholder={squareRequired ? "アプリで確かめた額" : "使っていなければ空欄"}/></label>
      <dl className="register-diff square-diff"><div><dt>システム</dt><dd>{yen(session.squareSales)}</dd></div><div className={squareDifference ? "mismatch strong" : "strong"}><dt>Square差額</dt><dd>{squareDifference === null ? "—" : signed(squareDifference)}</dd></div></dl>
    </div>
    <Difference counted={counted} expected={expected}/>
    <label className="register-field">繰越準備金（ドロアに残す額）<NumericInput label="繰越準備金" value={carry} onChange={setCarry} maxLength={8}/></label>
    <p className="register-deposit">銀行預入金<strong>{valid ? yen(counted - carryOver) : "—"}</strong></p>
    {!valid && counted > 0 && <p className="button-reason">繰越準備金は実現金残高（{yen(counted)}）以下にしてください。</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    <Reason ready={ready} allowed={allowed} action="精算"/>
    {!squareReady && counted > 0 && <p className="button-reason">この営業には Square 売上があります。Square アプリで確かめた売上を入力してください。</p>}
    <button className="register-submit" disabled={!online || busy || !valid || !ready || !allowed || !squareReady} onClick={() => setStep(mismatch ? "mismatch" : "confirm")}>{busy ? "精算中…" : "精算する"}</button>
    <MismatchDialog open={step === "mismatch"} action="精算" busy={busy} cash={{ counted, expected }} square={square} onCancel={() => setStep("idle")} onConfirm={() => setStep("confirm")}/>
    <RecordConfirmDialog open={step === "confirm"} action="精算" busy={busy} cash={{ counted, expected }} close={{ carryOver, square }} onCancel={() => setStep("idle")} onConfirm={() => void close()}/>
  </CountLayout>;
}

/**
 * 精算の前に片付ける注文。未会計の注文は、来店しなかったお客様の分を責任者がまとめて取消（void）できる。
 * 1件ずつ通常の「注文をキャンセル」と同じ処理を行うので、残数の戻し・厨房と呼出表示からの削除・操作ログも同じになる。
 * まとめて取消は精算の一部として、権限タブの「精算（レジ締め）・未会計のまとめて取消」に従う。
 */
function CloseChecklist({ blockers, online, action = "精算" }: { blockers: ReturnType<typeof closeBlockers<Order>>; online: boolean; action?: "精算" | "レジ開け" }) {
  const { staff, can } = usePermissions();
  const allowed = can("registerClose");
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const numbers = (orders: { callNumber: string }[]) => orders.slice(0, 8).map(o => o.callNumber).join("・") + (orders.length > 8 ? ` ほか${orders.length - 8}件` : "");
  async function voidAll() {
    const targets = blockers.unpaid;
    setProgress({ done: 0, total: targets.length }); setError("");
    for (const [index, order] of targets.entries()) {
      try { await post(`/api/orders/${order.id}/cancel`, { reason: reason.trim(), staffToken: staff?.token }); }
      catch (e) { setError(`${order.callNumber} を取り消せませんでした：${(e as Error).message}`); break; }
      setProgress({ done: index + 1, total: targets.length });
    }
    setVoiding(false); setProgress(null);
  }
  const rows = [
    { key: "unpaid", label: "未会計", orders: blockers.unpaid, help: "お客様が来たら受付・会計で会計する。来店しなかった注文は取消（void）する。" },
    { key: "processing", label: "Square決済の確認待ち", orders: blockers.processing, help: "受付・会計で注文を開き、Squareの取引を照合する。" },
    { key: "paid", label: "会計済み・受け渡し前", orders: blockers.paid, help: "商品を渡して「商品を手渡し・注文完了」を押す。渡せない場合は会計を取り消して返金する。" },
  ].filter(row => row.orders.length);
  return <div className="management-panel register-view close-checklist">
    <h2>{action}の前に片付ける注文（{blockers.total}件）</h2>
    <p className="register-note-line">{action === "精算" ? "受け渡し前の注文が残っている間は精算できません。" : "前の営業の受け渡し前の注文が残っています。呼出番号が重なるため、片付けるまでレジ開けできません。"}すべて片付けると、ここに金種の入力が表示されます。</p>
    <ul>{rows.map(row => <li key={row.key} className={`close-blocker ${row.key}`}>
      <div className="close-blocker-head"><b>{row.label}</b><strong>{row.orders.length}<small>件</small></strong></div>
      <p className="close-blocker-numbers">{numbers(row.orders)}</p>
      <p className="close-blocker-help">{row.help}</p>
    </li>)}</ul>
    {error && <p className="alert" role="alert">{error}</p>}
    <div className="close-checklist-actions">
      <a className="button secondary" href="/cashier">受付・会計を開く</a>
      {blockers.unpaid.length > 0 && <button type="button" className="danger secondary" disabled={!online || !allowed || !!progress} onClick={() => { setReason(""); setVoiding(true); }}>未会計 {blockers.unpaid.length}件をまとめて取消</button>}
    </div>
    {blockers.unpaid.length > 0 && <Reason ready={!!staff} allowed={allowed} action="まとめて取消"/>}
    <ConfirmDialog open={voiding} title={`未会計の注文 ${blockers.unpaid.length}件を取り消しますか？`} confirmLabel={progress ? `取り消しています…（${progress.done}/${progress.total}）` : "まとめて取り消す"} cancelLabel="戻る" busy={!!progress} confirmDisabled={!reason.trim() || !online} compact
      onCancel={() => setVoiding(false)} onConfirm={() => void voidAll()}>
      <p className="close-blocker-numbers">{numbers(blockers.unpaid)}</p>
      <p>調理中の注文も厨房と呼出表示から消えます。お客様が来店していないことを確かめてから取り消してください。{action === "精算" ? "取り消した件数と金額は精算レポートに残ります。" : "操作ログに1件ずつ残ります。"}</p>
      <label className="modal-field">取消理由<input value={reason} maxLength={200} placeholder="例：営業終了までに来店なし" onChange={event => setReason(event.target.value)}/></label>
    </ConfirmDialog>
  </div>;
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
  // 値が空の行は小見出し（売上・税率別・現金など）。
  return <table className="management-table"><tbody>{closeReceiptRows(session).map(([label, value], i) => value === ""
    ? <tr key={`${label}-${i}`} className="report-section"><th colSpan={2}>{label.replace(/^【(.*)】$/, "$1")}</th></tr>
    : <tr key={`${label}-${i}`}><th>{label}</th><td>{value}</td></tr>)}</tbody></table>;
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
 * 精算レポートの印刷とCSV。レシートプリンタを使えるときはレシートプリンタに送り、
 * 使えないときはこのレポートだけを端末の印刷で出す（ほかの部分は印刷用CSSで隠す）。
 */
function ReportActions({ session, printed }: { session: RegisterSession; printed?: boolean }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [printing, setPrinting] = useState(false); const [sent, setSent] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const devices = useDeviceSettings(); const printers = usePrinterStatus();
  const printer = devices.printer && printers.length > 0;
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(session.openedAt);
  async function print() {
    if (!printer) { const report = ref.current?.closest(".report-print") as HTMLElement | null; if (report) printElement(report); return; }
    setPrinting(true); setError(""); setSent(false);
    try { await post("/api/printer/print", { kind: "report", sessionId: session.id }); setSent(true); }
    catch (e) { setError((e as Error).message); }
    finally { setPrinting(false); }
  }
  return <div className="report-actions" ref={ref}>
    <button type="button" className="secondary" disabled={printing} onClick={print}><Printer size={18}/>{printing ? "送信中…" : printer ? "レシートプリンタで印刷" : "印刷"}</button>
    <button type="button" className="secondary" disabled={busy} onClick={async () => {
      setBusy(true); setError("");
      try { downloadCsv(sessionCsv(session, await loadSessionEvents(session.id)), `register-${day}-${session.id.slice(0, 8)}.csv`); }
      catch (e) { setError(`記録を読み込めませんでした（${(e as Error).message}）。`); }
      finally { setBusy(false); }
    }}><Download size={18}/>{busy ? "作成中…" : "CSV出力"}</button>
    {error && <p className="alert" role="alert">{error}</p>}
    {printed === true && !sent && <SuccessToast>精算レポートをレシートプリンタで印刷しました。</SuccessToast>}
    {printed === false && <p className="alert" role="status">レシートプリンタが使えないため印刷していません。「印刷」で端末から印刷してください。</p>}
    {sent && <SuccessToast>レシートプリンタに送りました。</SuccessToast>}
  </div>;
}

/** ボタンを押せない理由。担当者が未設定・責任者でない、を同じ形で出す。 */
function Reason({ ready, allowed = true, action }: { ready: boolean; allowed?: boolean; action: string }) {
  if (!ready) return <p className="button-reason">担当者が未設定です。画面上部の「IDとパスを入力」で担当者を設定すると{action}できます。</p>;
  if (!allowed) return <p className="button-reason">{action}は責任者だけができます。責任者のIDとパスに切り替えてください。</p>;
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
