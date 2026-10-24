"use client";
import { useRef, useState } from "react";
import { Printer, ScrollText } from "lucide-react";
import { rateOf, subtotalOf, taxBreakdown } from "@/lib/orders/tax";
import { printElement } from "@/lib/print";
import type { Order } from "@/types/order";
import { useCurrentStaff } from "@/hooks/use-staff";
import { Issuer, paidStaffCode } from "./receipt";
import { post } from "./session";
import { Dialog, yen } from "./ui";
import { SuccessToast, Toast } from "./toast";
import { ExclusiveTaxRow, TaxRows } from "./tax-rows";

const date = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);

/**
 * レシート（お買上げ明細）のボタン。レシートプリンタが使えるときはボタン1回で印刷し、
 * 使えないときは画面にレシートを出して、この端末の印刷（AirPrint など）で出す。どちらも回数と担当者を記録する。
 */
export function SaleReceiptButton({ order, staffToken, printer }: { order: Order; staffToken: string | null; printer: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const guard = useRef(false);
  async function issue(print: boolean) {
    if (guard.current || !staffToken) return false;
    guard.current = true; setBusy(true); setError(""); setMessage("");
    try { const result = await post<{ count: number }>(`/api/orders/${order.id}/sale-receipt`, { staffToken, print }); setCount(result.count); return true; }
    catch (e) { setError((e as Error).message); return false; }
    finally { guard.current = false; setBusy(false); }
  }
  const printed = order.saleReceiptCount ?? 0;
  return <>
    <button type="button" className="secondary receipt-button" disabled={busy || !staffToken} title={!staffToken ? "担当者を設定すると印刷できます" : undefined}
      onClick={async () => { if (!printer) { setError(""); setMessage(""); setOpen(true); return; } if (await issue(true)) setMessage("レシートをレシートプリンタに送りました。"); }}>
      <ScrollText size={18}/>{busy && printer ? "送っています…" : "レシート"}{printed > 0 && `（印刷済み ${printed}回）`}
    </button>
    {message && <SuccessToast key={message}>{message}</SuccessToast>}
    {error && !open && <Toast tone="error" onClose={() => setError("")}>{error}</Toast>}
    <Dialog open={open} title="レシート" wide onClose={() => setOpen(false)}>
      <div className="receipt-panel">
        <SaleReceiptPaper ref={ref} order={order} reissue={(count ?? printed + 1) > 1}/>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={() => setOpen(false)}>閉じる</button>
          <button type="button" disabled={busy || !staffToken} onClick={async () => { if (await issue(false)) setTimeout(() => { if (ref.current) printElement(ref.current); }, 0); }}><Printer size={18}/>{busy ? "記録中…" : "印刷"}</button>
        </div>
      </div>
    </Dialog>
  </>;
}

/** 画面に出すレシート（端末の印刷でもこのまま出す）。レシートプリンタの saleReceiptXml と同じ項目。 */
export function SaleReceiptPaper({ ref, order, reissue }: { ref?: React.Ref<HTMLDivElement>; order: Order; reissue: boolean }) {
  const discount = order.discountAmount ?? 0, subtotal = order.subtotal ?? subtotalOf(order.items);
  const exclusive = order.taxMode === "exclusive";
  const taxes = taxBreakdown(order.items, discount, order.taxMode).filter(t => t.amount);
  const staffCode = paidStaffCode(order, useCurrentStaff().list.data);
  const received = order.paymentMethod === "cash" && typeof order.cashReceived === "number" && order.cashReceived >= order.totalAmount ? order.cashReceived : null;
  return <div className="receipt-paper" ref={ref}>
    <h3>レシート{reissue && <span className="receipt-reissue">（再発行）</span>}</h3>
    <table className="receipt-lines"><tbody>
      {order.items.map(item => <tr key={item.rewardCouponCode ?? `${item.productId}:${item.optionId ?? ""}`}><th>{item.name}{rateOf(item) === 8 && " ※"}<small> × {item.quantity}</small></th><td>{yen(item.price * item.quantity)}</td></tr>)}
      {(discount > 0 || exclusive) && <tr className="receipt-sub"><th>{exclusive ? "小計（税抜）" : "小計"}</th><td>{yen(subtotal)}</td></tr>}
      {discount > 0 && <><tr><th>割引{order.discountReason && <small>（{order.discountReason}）</small>}</th><td>−{yen(discount)}</td></tr></>}
      <ExclusiveTaxRow taxes={taxes} exclusive={exclusive}/>
      <tr className="receipt-sub"><th>合計</th><td>{yen(order.totalAmount)}</td></tr>
      <TaxRows taxes={taxes} exclusive={exclusive}/>
      {received !== null && <><tr><th>お預かり</th><td>{yen(received)}</td></tr><tr><th>お釣り</th><td>{yen(received - order.totalAmount)}</td></tr></>}
    </tbody></table>
    {order.items.some(i => rateOf(i) === 8) && <p className="receipt-fine">※は軽減税率（8%）対象です。</p>}
    <dl className="receipt-meta">
      <div><dt>日時</dt><dd>{date(order.paidAt ?? order.createdAt)}</dd></div>
      <div><dt>お支払い</dt><dd>{order.paymentMethod === "cash" ? "現金" : order.paymentMethod === "square" ? "カード等（Square）" : ""}</dd></div>
      <div><dt>番号</dt><dd>{order.callNumber}／{order.id.slice(0, 10)}</dd></div>
      {staffCode && <div><dt>担当</dt><dd>{staffCode}</dd></div>}
    </dl>
    <Issuer/>
  </div>;
}
