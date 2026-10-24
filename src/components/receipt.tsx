"use client";
import { SuccessToast } from "./toast";
import { useRef, useState } from "react";
import { Printer } from "lucide-react";
import { rateOf, subtotalOf, taxBreakdown } from "@/lib/orders/tax";
import { ExclusiveTaxRow, TaxRows } from "./tax-rows";
import { printElement } from "@/lib/print";
import { useStoreSettings } from "@/hooks/use-store";
import { STAMP_THRESHOLD } from "@/lib/printer/epson";
import { post } from "./session";
import { yen } from "./ui";
import type { Order } from "@/types/order";
import { useCurrentStaff } from "@/hooks/use-staff";

/**
 * 領収書（適格簡易請求書の記載事項：発行者名・登録番号・取引日・品目・税率ごとの対象額と税額）。
 * 発行者（店名・住所・電話・登録番号）は店舗の情報（settings/store。機器設定で責任者が入れる）から出す。
 * 登録番号は適格請求書発行事業者として登録しているときだけ入れ、空なら印字しない（ふつうの領収書になる）。店舗名が未設定のまま印刷しないよう、画面に目立つ形で出す。
 * printer のときはレシートプリンタに印刷予約を送り、そうでなければこの端末の印刷で画面の領収書を出す。
 */
const date = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);

/** 店舗名が未設定のときの警告（設定を読み込んでいる間は出さない）。 */
export function StoreNameMissing() {
  const store = useStoreSettings();
  if (store.loading || store.name) return null;
  return <p className="alert" role="status">店舗名が未設定です。発行者の分からない領収書にならないよう、責任者が「機器設定」の「店舗の情報」で入れてください。</p>;
}
/** 発行者の欄（店名・住所・電話・登録番号。登録番号は登録しているときだけ）。 */
/** 会計した担当者の ID（担当者の一覧から引く。消された担当者・前の注文で分からなければ空）。 */
export const paidStaffCode = (order: Pick<Order, "paidStaffId">, list: { id: string; code?: string }[]) => list.find(s => s.id === order.paidStaffId)?.code ?? "";
/** staffCode は印字する担当者の ID（お客様に渡す紙には名前を出さない）。 */
export function Issuer({ staffCode = "" }: { staffCode?: string }) {
  const store = useStoreSettings();
  return <p className="receipt-issuer"><b>{store.name || "（店舗名未設定）"}</b>
    {store.seller && <><br/>{store.seller}</>}
    {store.address.map(line => <span key={line}><br/>{line}</span>)}
    {store.tel && <><br/>TEL {store.tel}</>}
    {store.registrationNumber && <><br/>登録番号 {store.registrationNumber}</>}
    {staffCode && <><br/>担当 {staffCode}</>}
    {store.receiptMessage && <span className="receipt-message"><br/>{store.receiptMessage}</span>}</p>;
}
/** 宛名を空けたときは「上様」にせず、お客様が手で書けるよう空けておく。 */
export const RECEIPT_TO_PLACEHOLDER = "空欄なら宛名を空けて印刷（手書き用）";
const BLANK_TO = "\u3000".repeat(12);

/**
 * 形。roll はふつうのレシート、landscape は一般的な横型の領収書。どちらもレシートプリンタで出す（横型はレシート紙に90度回して印字し、紙を横にして読む）。
 * プリンタが使えないときは端末の印刷で出す（横型は A5 横の普通紙）。
 */
export type ReceiptFormat = "roll" | "landscape";
export const RECEIPT_FORMATS: [ReceiptFormat, string][] = [["roll", "レシート（縦）"], ["landscape", "横型"]];
const day = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric" }).format(at);

/** 用紙の選び方（レシート／横型）。 */
export function ReceiptFormatPicker({ value, onChange }: { value: ReceiptFormat; onChange: (value: ReceiptFormat) => void }) {
  return <div className="list-filter receipt-format" role="radiogroup" aria-label="領収書の形">{RECEIPT_FORMATS.map(([key, label]) => <button type="button" key={key} role="radio" aria-checked={value === key} className={value === key ? "" : "secondary"} onClick={() => onChange(key)}>{label}</button>)}</div>;
}

/** 画面に出す領収書（端末の印刷でもこのまま出す）。lines は品目などの行（レシートの形のときだけ出す）。 */
export function ReceiptPaper({ ref, format = "roll", reissue, to, note, total, lines, taxes, exclusive = false, reducedMark, at, method, reference, staffCode }: {
  ref?: React.Ref<HTMLDivElement>; format?: ReceiptFormat; reissue: boolean; to: string; note: string; total: number; lines?: React.ReactNode; exclusive?: boolean;
  taxes: { rate: number; amount: number; tax: number }[]; reducedMark: boolean; at: number; method: string; reference: string; staffCode: string;
}) {
  if (format === "landscape") {
    const stamp = total - taxes.reduce((sum, t) => sum + t.tax, 0) >= STAMP_THRESHOLD;
    return <div className="receipt-paper receipt-landscape" ref={ref}>
      <header>
        <h3>領収書{reissue && <span className="receipt-reissue">（再発行）</span>}</h3>
        <dl><div><dt>No.</dt><dd>{reference}</dd></div><div><dt>日付</dt><dd>{day(at)}</dd></div></dl>
      </header>
      <p className="receipt-to"><b>{to.trim() || BLANK_TO}</b></p>
      <p className="receipt-total"><span>金額</span>{yen(total)}-<small>（税込）</small></p>
      <p className="receipt-note">但し {note.trim() || "お品代として"}<br/>上記正に領収いたしました</p>
      <footer>
        <table className="receipt-breakdown"><caption>内訳</caption><tbody>
          {taxes.map(t => <tr key={t.rate}><th>{t.rate}%対象{t.rate === 8 && "（軽減税率）"}</th><td>{yen(t.amount)}</td><td>内消費税 {yen(t.tax)}</td></tr>)}
          {method && <tr><th>お支払い</th><td colSpan={2}>{method}</td></tr>}
        </tbody></table>
        {stamp && <div className="receipt-stamp" aria-label="収入印紙を貼る枠">収入<br/>印紙</div>}
        <Issuer staffCode={staffCode}/>
      </footer>
    </div>;
  }
  return <div className="receipt-paper" ref={ref}>
    <h3>領収書{reissue && <span className="receipt-reissue">（再発行）</span>}</h3>
    <p className="receipt-to"><b>{to.trim() || BLANK_TO}</b></p>
    <p className="receipt-total">{yen(total)}<small>（税込）</small></p>
    <p>但し {note.trim() || "お品代として"}　上記正に領収いたしました</p>
    <table className="receipt-lines"><tbody>
      {lines}
      <ExclusiveTaxRow taxes={taxes} exclusive={exclusive}/>
      <tr className="receipt-sub"><th>合計</th><td>{yen(total)}</td></tr>
      <TaxRows taxes={taxes} exclusive={exclusive}/>
    </tbody></table>
    {reducedMark && <p className="receipt-fine">※は軽減税率（8%）対象です。</p>}
    <dl className="receipt-meta">
      <div><dt>日時</dt><dd>{date(at)}</dd></div>
      {method && <div><dt>お支払い</dt><dd>{method}</dd></div>}
      <div><dt>番号</dt><dd>{reference}</dd></div>
      {staffCode && <div><dt>担当</dt><dd>{staffCode}</dd></div>}
    </dl>
    <Issuer/>
  </div>;
}

export function ReceiptPanel({ order, staffToken, printer, onClose }: { order: Order; staffToken: string | null; printer: boolean; onClose: () => void }) {
  const [name, setName] = useState("");
  const [note, setNote] = useState("お品代として");
  const staffList = useCurrentStaff().list.data;
  const [format, setFormat] = useState<ReceiptFormat>("roll");
  const toPrinter = printer;
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [issued, setIssued] = useState<number | null>(null); const [sent, setSent] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const subtotal = order.subtotal ?? subtotalOf(order.items);
  const discount = order.discountAmount ?? 0;
  const exclusive = order.taxMode === "exclusive";
  const taxes = taxBreakdown(order.items, discount, order.taxMode);
  // 今回の印刷が何回目か。発行を記録したあとはその回数、まだなら記録済みの回数＋1。
  const count = issued ?? (order.receiptCount ?? 0) + 1;
  async function print() {
    if (!staffToken) { setError("担当者を設定してください。"); return; }
    setBusy(true); setError(""); setSent(false);
    try {
      const result = await post<{ count: number }>(`/api/orders/${order.id}/receipt`, toPrinter ? { staffToken, print: true, to: name, note, layout: format } : { staffToken });
      setIssued(result.count);
      if (toPrinter) { setSent(true); return; }
      // 回数を反映してから印刷する。
      setTimeout(() => { if (ref.current) printElement(ref.current); }, 0);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="receipt-panel">
    <ReceiptFormatPicker value={format} onChange={value => { setFormat(value); setSent(false); }}/>
    <div className="receipt-form">
      <label>宛名<input value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder={RECEIPT_TO_PLACEHOLDER}/></label>
      <label>但し書き<input value={note} maxLength={40} onChange={e => setNote(e.target.value)}/></label>
    </div>
    <StoreNameMissing/>
    <ReceiptPaper ref={ref} format={format} reissue={count > 1} to={name} note={note} total={order.totalAmount}
      lines={<>
        {order.items.map(item => <tr key={item.rewardCouponCode ?? `${item.productId}:${item.optionId ?? ""}`}><th>{item.name}{rateOf(item) === 8 && " ※"}<small> × {item.quantity}</small></th><td>{yen(item.price * item.quantity)}</td></tr>)}
        {(discount > 0 || exclusive) && <tr className="receipt-sub"><th>{exclusive ? "小計（税抜）" : "小計"}</th><td>{yen(subtotal)}</td></tr>}
        {discount > 0 && <><tr><th>割引{order.discountReason && <small>（{order.discountReason}）</small>}</th><td>−{yen(discount)}</td></tr></>}
      </>}
      taxes={taxes} exclusive={exclusive} reducedMark={order.items.some(i => rateOf(i) === 8)} at={order.paidAt ?? order.createdAt}
      method={order.paymentMethod === "cash" ? "現金" : order.paymentMethod === "square" ? "カード等（Square）" : ""}
      reference={`${order.callNumber}／${order.id.slice(0, 10)}`} staffCode={paidStaffCode(order, staffList)}/>
    {error && <p className="alert" role="alert">{error}</p>}
    {sent && <SuccessToast>レシートプリンタに送りました。セルフ注文のそばのプリンタから出ます。</SuccessToast>}
    <div className="modal-actions">
      <button type="button" className="secondary" onClick={onClose}>閉じる</button>
      <button type="button" disabled={busy || !staffToken} onClick={print}><Printer size={18}/>{busy ? "記録中…" : `${count > 1 ? "再発行して" : ""}${toPrinter ? "レシートプリンタで印刷" : "印刷"}`}</button>
    </div>
  </div>;
}
