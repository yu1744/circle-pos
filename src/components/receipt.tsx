"use client";
import { useRef, useState } from "react";
import { Printer } from "lucide-react";
import { rateOf, subtotalOf, taxBreakdown } from "@/lib/orders/tax";
import { printElement } from "@/lib/print";
import { post } from "./session";
import { yen } from "./ui";
import type { Order } from "@/types/order";

/**
 * 領収書（適格簡易請求書の記載事項：発行者名・登録番号・取引日・品目・税率ごとの対象額と税額）。
 * 発行者名と登録番号は環境変数で設定する。未設定のまま印刷しないよう、画面に目立つ形で出す。
 * printer のときはレシートプリンタに印刷予約を送り、そうでなければこの端末の印刷で画面の領収書を出す。
 */
const STORE_NAME = process.env.NEXT_PUBLIC_STORE_NAME ?? "";
const REGISTRATION_NUMBER = process.env.NEXT_PUBLIC_INVOICE_REGISTRATION_NUMBER ?? "";
const date = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);

export function ReceiptPanel({ order, staffToken, printer, onClose }: { order: Order; staffToken: string | null; printer: boolean; onClose: () => void }) {
  const [name, setName] = useState("");
  const [note, setNote] = useState("お品代として");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [issued, setIssued] = useState<number | null>(null); const [sent, setSent] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const subtotal = order.subtotal ?? subtotalOf(order.items);
  const discount = order.discountAmount ?? 0;
  const taxes = taxBreakdown(order.items, discount);
  // 今回の印刷が何回目か。発行を記録したあとはその回数、まだなら記録済みの回数＋1。
  const count = issued ?? (order.receiptCount ?? 0) + 1;
  async function print() {
    if (!staffToken) { setError("担当者を設定してください。"); return; }
    setBusy(true); setError(""); setSent(false);
    try {
      const result = await post<{ count: number }>(`/api/orders/${order.id}/receipt`, printer ? { staffToken, print: true, to: name, note } : { staffToken });
      setIssued(result.count);
      if (printer) { setSent(true); return; }
      // 回数を反映してから印刷する。
      setTimeout(() => { if (ref.current) printElement(ref.current); }, 0);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="receipt-panel">
    <div className="receipt-form">
      <label>宛名<input value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="空欄なら「上様」"/></label>
      <label>但し書き<input value={note} maxLength={40} onChange={e => setNote(e.target.value)}/></label>
    </div>
    {(!STORE_NAME || !REGISTRATION_NUMBER) && <p className="alert" role="status">店舗名または登録番号が未設定です。インボイスとして使えないため、管理者に設定を依頼してください。</p>}
    <div className="receipt-paper" ref={ref}>
      <h3>領収書{count > 1 && <span className="receipt-reissue">（再発行）</span>}</h3>
      <p className="receipt-to"><b>{name.trim() || "上様"}</b></p>
      <p className="receipt-total">{yen(order.totalAmount)}<small>（税込）</small></p>
      <p>但し {note.trim() || "お品代として"}　上記正に領収いたしました</p>
      <table className="receipt-lines"><tbody>
        {order.items.map(item => <tr key={item.productId}><th>{item.name}{rateOf(item) === 8 && " ※"}<small> × {item.quantity}</small></th><td>{yen(item.price * item.quantity)}</td></tr>)}
        {discount > 0 && <><tr className="receipt-sub"><th>小計</th><td>{yen(subtotal)}</td></tr><tr><th>割引{order.discountReason && <small>（{order.discountReason}）</small>}</th><td>−{yen(discount)}</td></tr></>}
        <tr className="receipt-sub"><th>合計</th><td>{yen(order.totalAmount)}</td></tr>
        {taxes.map(t => <tr key={t.rate} className="receipt-tax"><th>{t.rate}%対象{t.rate === 8 && "（軽減税率）"}</th><td>{yen(t.amount)}（内消費税 {yen(t.tax)}）</td></tr>)}
      </tbody></table>
      {taxes.some(t => t.rate === 8) && <p className="receipt-fine">※は軽減税率（8%）対象です。</p>}
      <dl className="receipt-meta">
        <div><dt>日時</dt><dd>{date(order.paidAt ?? order.createdAt)}</dd></div>
        <div><dt>お支払い</dt><dd>{order.paymentMethod === "cash" ? "現金" : order.paymentMethod === "square" ? "カード等（Square）" : ""}</dd></div>
        <div><dt>番号</dt><dd>{order.callNumber}／{order.id.slice(0, 10)}</dd></div>
        {order.paidStaffName && <div><dt>担当</dt><dd>{order.paidStaffName}</dd></div>}
      </dl>
      <p className="receipt-issuer"><b>{STORE_NAME || "（店舗名未設定）"}</b><br/>登録番号 {REGISTRATION_NUMBER || "（未設定）"}</p>
    </div>
    {error && <p className="alert" role="alert">{error}</p>}
    {sent && <p className="success-message" role="status">レシートプリンタに送りました。セルフ注文のそばのプリンタから出ます。</p>}
    <div className="modal-actions">
      <button type="button" className="secondary" onClick={onClose}>閉じる</button>
      <button type="button" disabled={busy || !staffToken} onClick={print}><Printer size={18}/>{busy ? "記録中…" : `${count > 1 ? "再発行して" : ""}${printer ? "レシートプリンタで印刷" : "印刷"}`}</button>
    </div>
  </div>;
}
