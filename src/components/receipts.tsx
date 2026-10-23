"use client";
import { Toast } from "./toast";
import { useEffect, useRef, useState } from "react";
import { Printer, Search } from "lucide-react";
import { useCurrentStaff } from "@/hooks/use-staff";
import { useOnline } from "@/hooks/use-live";
import { useDeviceSettings, usePrinterStatus } from "@/hooks/use-printer";
import { printerState } from "@/lib/printer/epson";
import { businessDate } from "@/lib/orders/domain";
import { MANUAL_RECEIPT_METHODS, manualTaxes, type ManualReceiptMethod } from "@/lib/receipts/domain";
import { printElement } from "@/lib/print";
import { CashierNav } from "./section-nav";
import { NumericInput } from "./keypad";
import { RECEIPT_TO_PLACEHOLDER, ReceiptFormatPicker, ReceiptPanel, ReceiptPaper, StoreNameMissing, type ReceiptFormat } from "./receipt";
import { post } from "./session";
import { Empty, clockTime, yen } from "./ui";
import type { Order } from "@/types/order";
import { InfoButton } from "./manual-dialog";

/**
 * 領収書の発行・再発行。注文から出す（受付日と呼出番号で探す）か、金額を入力して出す（前払い・まとめ払いなど注文に結び付かないもの）。
 * QR リーダーは会計の画面にしかないので、ここでは番号と日付で探す。
 */
type Mode = "order" | "manual";
export function ReceiptIssuer() {
  const { staff } = useCurrentStaff();
  const online = useOnline();
  const devices = useDeviceSettings(); const printers = usePrinterStatus();
  const printer = devices.printer && printerState(printers, devices.printer, Date.now()) === "ok";
  const [mode, setMode] = useState<Mode>("order");
  return <><CashierNav/>
    <div className="list-filter receipt-mode" role="radiogroup" aria-label="領収書の出し方">
      {([["order", "注文から"], ["manual", "金額を入力"]] as const).map(([key, label]) => <button type="button" key={key} role="radio" aria-checked={mode === key} className={mode === key ? "" : "secondary"} onClick={() => setMode(key)}>{label}</button>)}
    </div>
    {mode === "order" ? <FromOrder staffToken={staff?.token ?? null} printer={printer}/> : <Manual staffToken={staff?.token ?? null} printer={printer} online={online}/>}
  </>;
}

const paymentLabel = (o: Order) => o.fulfillmentStatus === "cancelled" ? (o.paymentStatus === "refunded" ? "会計取消" : "キャンセル") : o.paymentStatus === "paid" ? "会計済み" : o.paymentStatus === "refunded" ? "会計取消" : "未会計";

function FromOrder({ staffToken, printer }: { staffToken: string | null; printer: boolean }) {
  const [date, setDate] = useState(() => businessDate(new Date()));
  const [number, setNumber] = useState("");
  const [result, setResult] = useState<{ orders: Order[]; truncated: boolean } | null>(null);
  const [selected, setSelected] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function search(value = date) {
    setBusy(true); setError(""); setSelected(null);
    try { setResult(await post<{ orders: Order[]; truncated: boolean }>("/api/orders/history", { date: value })); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  // 開いたら今日の注文を出しておく（いちばん多いのは、会計を終えたばかりのお客様の領収書）。
  useEffect(() => { void search(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = (result?.orders ?? []).filter(o => !number || Number(o.callNumber.replace(/\D/g, "")) === Number(number)).reverse();
  // 番号が1件に決まったら、そのまま開く（会計済みのとき）。
  useEffect(() => { if (number && shown.length === 1 && shown[0].paymentStatus === "paid") setSelected(shown[0]); }, [number, result]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="management-layout receipts-layout">
    <section className="management-panel">
      <h2>注文を探す<InfoButton manual="receipts" section="注文から発行"/></h2>
      <form className="receipt-search" onSubmit={e => { e.preventDefault(); void search(); }}>
        <label>受付日<input type="date" value={date} max={businessDate(new Date())} onChange={e => setDate(e.target.value)} required/></label>
        <label>呼出番号（任意）<NumericInput label="呼出番号" kind="code" maxLength={4} value={number} onChange={setNumber} placeholder="例：12"/></label>
        <button type="submit" disabled={busy || !date}><Search size={18}/>{busy ? "探しています…" : "探す"}</button>
      </form>
      {error && <p className="alert" role="alert">{error}</p>}
      {result?.truncated && <p className="alert" role="status">500件までしか表示していません。呼出番号で絞り込んでください。</p>}
      {result && <div className="past-order-list">{shown.length ? shown.map(o => <button type="button" key={o.id} aria-pressed={selected?.id === o.id} className={`past-order-row ${selected?.id === o.id ? "selected" : ""}`} disabled={o.paymentStatus !== "paid"} title={o.paymentStatus !== "paid" ? "領収書は会計済みの注文だけに出せます" : undefined} onClick={() => setSelected(o)}>
        <strong>{o.callNumber}</strong><span>{clockTime(o.paidAt ?? o.createdAt)}</span><span>{paymentLabel(o)}{(o.receiptCount ?? 0) > 0 && `・発行${o.receiptCount}回`}</span><b>{yen(o.totalAmount)}</b>
      </button>) : <p className="empty">{number ? "この番号の注文は見つかりません。" : "この日の注文は見つかりません。"}</p>}</div>}
    </section>
    <section className="management-panel">
      {selected ? <>
        <h2>{selected.callNumber} の領収書<small className="receipt-heading-note">{selected.businessDate} 会計 {clockTime(selected.paidAt ?? selected.createdAt)}</small></h2>
        <ReceiptPanel key={selected.id} order={selected} staffToken={staffToken} printer={printer} onClose={() => setSelected(null)}/>
      </> : <Empty title="注文を選んでください">受付日と呼出番号で探し、会計済みの注文を選ぶと領収書を出せます。2回目からは「再発行」と印字します。</Empty>}
    </section>
  </div>;
}

const EMPTY_FORM = { to: "", note: "", amount10: "", amount8: "", method: "" as ManualReceiptMethod };
function Manual({ staffToken, printer, online }: { staffToken: string | null; printer: boolean; online: boolean }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [issued, setIssued] = useState<{ reference: string; at: number } | null>(null);
  const [format, setFormat] = useState<ReceiptFormat>("roll");
  const toPrinter = printer;
  const ref = useRef<HTMLDivElement>(null);
  const amount10 = Number(form.amount10 || 0), amount8 = Number(form.amount8 || 0), total = amount10 + amount8;
  const taxes = manualTaxes(amount10, amount8);
  const set = (patch: Partial<typeof EMPTY_FORM>) => { setForm({ ...form, ...patch }); setIssued(null); setMessage(""); };
  async function issue() {
    if (!staffToken || total <= 0) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await post<{ reference: string; issuedAt: number }>("/api/receipts", { staffToken, to: form.to, note: form.note, amount10, amount8, method: form.method, print: toPrinter, layout: format });
      setIssued({ reference: result.reference, at: result.issuedAt });
      if (toPrinter) { setMessage(`領収書（番号 ${result.reference}）をレシートプリンタに送りました。`); setForm(EMPTY_FORM); return; }
      setMessage(`領収書（番号 ${result.reference}）を発行しました。`);
      // 番号を反映してから印刷する。
      setTimeout(() => { if (ref.current) printElement(ref.current); }, 0);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="management-layout receipts-layout">
    <form className="management-panel management-form" onSubmit={e => { e.preventDefault(); void issue(); }}>
      <h2>金額を入力して発行<InfoButton manual="receipts" section="金額を入力して発行"/></h2>
      <p className="register-note-line">注文に結び付かない支払い（前払い・まとめ払いなど）の領収書です。発行したことだけを記録し、売上には入りません。</p>
      <ReceiptFormatPicker value={format} onChange={value => { setFormat(value); setMessage(""); }}/>
      <div className="receipt-form">
        <label>10%対象（税込・円）<NumericInput label="10%対象の金額" kind="code" maxLength={8} value={form.amount10} onChange={amount10 => set({ amount10 })} placeholder="例：1200"/></label>
        <label>8%対象（税込・円・軽減）<NumericInput label="8%対象の金額" kind="code" maxLength={8} value={form.amount8} onChange={amount8 => set({ amount8 })} placeholder="例：800"/></label>
        <label>宛名<input value={form.to} maxLength={40} onChange={e => set({ to: e.target.value })} placeholder={RECEIPT_TO_PLACEHOLDER}/></label>
        <label>但し書き<input value={form.note} maxLength={40} onChange={e => set({ note: e.target.value })} placeholder="空欄なら「お品代として」"/></label>
      </div>
      <fieldset className="receipt-method"><legend>お支払い方法</legend>
        <div className="list-filter" role="radiogroup" aria-label="お支払い方法">{(Object.keys(MANUAL_RECEIPT_METHODS) as ManualReceiptMethod[]).map(key => <button type="button" key={key || "none"} role="radio" aria-checked={form.method === key} className={form.method === key ? "" : "secondary"} onClick={() => set({ method: key })}>{{ cash: "現金", card: "カード等", other: "その他", "": "書かない" }[key]}</button>)}</div>
      </fieldset>
      <StoreNameMissing/>
      {error && <p className="alert" role="alert">{error}</p>}
      {message && <Toast key={message} tone="success" onClose={() => setMessage("")} autoHide={6000}>{message}</Toast>}
      <button type="submit" disabled={!online || busy || !staffToken || total <= 0}><Printer size={18}/>{busy ? "記録中…" : `${total > 0 ? `${yen(total)}の` : ""}領収書を${toPrinter ? "レシートプリンタで印刷" : "印刷"}`}</button>
    </form>
    <section className="management-panel">
      <h2>見本</h2>
      <ReceiptPaper ref={ref} format={format} reissue={false} to={form.to} note={form.note} total={total} taxes={taxes} reducedMark={false}
        at={issued?.at ?? Date.now()} method={MANUAL_RECEIPT_METHODS[form.method]} reference={issued?.reference ?? "（発行時に決まります）"} staffCode=""/>
    </section>
  </div>;
}
