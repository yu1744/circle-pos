"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Banknote, Check, CreditCard, PackageCheck, Search } from "lucide-react";
import { useLive, useOnline } from "@/hooks/use-live";
import { post } from "./session";
import { ConfirmDialog, Elapsed, Empty, LiveStatus, yen } from "./ui";
import type { Order } from "@/types/order";

export function Cashier() {
  const live = useLive("orders", true); const online = useOnline();
  const [selected, setSelected] = useState<string | null>(null); const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => { setSelected(new URLSearchParams(window.location.search).get("order")); }, []);
  const ready = live.data.filter(o => o.kitchenStatus === "ready" && o.fulfillmentStatus === "pending");
  const orders = live.data.filter(o => o.callNumber.toLowerCase().includes(search.toLowerCase()));
  const order = live.data.find(o => o.id === selected);
  return <><div className="cashier-summary"><span className="pill">全注文 <b>{live.data.length}</b> 件 ／ 受取待ち {ready.length} 件</span><p>呼出番号を確認してから、お会計に進んでください。</p></div><LiveStatus {...live}/>{message && <p className="success-message" role="status">{message}</p>}<div className={`cashier-layout ${order ? "has-selection" : ""}`}><section className="order-list-panel"><label className="search"><Search size={20}/><input placeholder="呼出番号で検索（例: A-01）" aria-label="呼出番号で検索" value={search} onChange={e => setSearch(e.target.value)}/></label><div className="list-columns"><span>呼出番号 / 受付日時</span><span>会計状況 / 金額</span></div><div className="order-list">{orders.map(o => <button key={o.id} aria-pressed={o.id === selected} className={`order-row ${o.id === selected ? "selected" : ""}`} onClick={() => { setSelected(o.id); setMessage(""); }}><div><strong>{o.callNumber}</strong><small>{o.businessDate} · <Elapsed since={o.readyAt || o.createdAt}/></small></div><div><span className={`status ${o.paymentStatus}`}>{o.paymentStatus === "paid" ? "会計済み" : o.paymentStatus === "processing" ? "決済確認待ち" : "未会計"}</span><small>{o.fulfillmentStatus === "cancelled" ? "キャンセル済み" : o.fulfillmentStatus === "completed" ? "受け渡し済み" : o.kitchenStatus === "ready" ? "調理完了" : "調理待ち"}</small><b>{yen(o.totalAmount)}</b></div></button>)}</div>{!live.loading && !live.error && !orders.length && <Empty title={search ? "該当する番号はありません" : "注文はありません"}>{search ? "番号を確認して再検索してください。" : "注文を受け付けると、ここに表示されます。"}</Empty>}</section><section className="order-detail-panel">{order ? <PaymentPanel key={order.id} order={order} enabled={online && live.fresh} onBack={() => setSelected(null)} onComplete={() => { setSelected(null); setMessage(`${order.callNumber} のお渡しが完了しました。`); }}/> : <Empty title="注文を選択してください">お会計する呼出番号を一覧から選択します。</Empty>}</section></div></>;
}
function PaymentPanel({ order, enabled, onBack, onComplete }: { order: Order; enabled: boolean; onBack: () => void; onComplete: () => void }) {
  const [busy, setBusy] = useState(false); const guard = useRef(false);
  const [error, setError] = useState(""); const [cash, setCash] = useState("");
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cashConfirm, setCashConfirm] = useState(false); const [noCharge, setNoCharge] = useState(false);
  const [handoffConfirm, setHandoffConfirm] = useState(false);
  const [transactionId, setTransactionId] = useState(""); const [launchUrl, setLaunchUrl] = useState("");
  async function action(name: string, data = {}) {
    if (guard.current) return;
    guard.current = true; setBusy(true); setError("");
    try {
      const result = await post<{ url?: string }>(`/api/orders/${order.id}/${name}`, data);
      if (result.url) setLaunchUrl(result.url);
      if (name === "complete") onComplete();
      if (name === "square-reconcile") { setLaunchUrl(""); setNoCharge(false); }
    } catch (e) { setError((e as Error).message); }
    finally { guard.current = false; setBusy(false); }
  }
  const active = order.fulfillmentStatus === "pending";
  // 確認中に別端末が受け渡し・調理取り消しをしたら、確認そのものを捨てる。
  const canHandOff = active && order.paymentStatus === "paid" && order.kitchenStatus === "ready";
  useEffect(() => { if (handoffConfirm && !canHandOff) setHandoffConfirm(false); }, [handoffConfirm, canHandOff]);
  const received = Number(cash); const cashValid = cash === "" || (Number.isSafeInteger(received) && received >= order.totalAmount);
  return <><button className="text-button back" onClick={onBack}><ArrowLeft size={18}/> 一覧に戻る</button><div className="detail-heading"><div><p className="eyebrow">呼出番号</p><h2>{order.callNumber}</h2><small>{order.businessDate}</small></div><span className="pill green-pill"><Check size={15}/> {order.kitchenStatus === "ready" ? "調理完了" : "調理待ち"}</span></div><div className="receipt-columns"><span>商品名 / 数量</span><span>金額</span></div><div className="detail-items">{order.items.map(i => <div key={i.productId}><span>{i.name}<small>× {i.quantity}</small></span><b>{yen(i.price * i.quantity)}</b></div>)}</div><div className="payment-total"><span>お会計金額<small>（税込）</small></span><strong>{yen(order.totalAmount)}</strong></div>{error && <p className="alert" role="alert">{error}</p>}
    {active && order.paymentStatus === "unpaid" && <div className="payment-actions"><h3>お支払い方法</h3><button className="cash-button" disabled={!enabled || busy} onClick={() => setCashConfirm(value => !value)}><Banknote/> 現金でお会計</button>{cashConfirm && <div className="cash-confirm"><label>お預かり金額（任意）<input inputMode="numeric" type="number" min={order.totalAmount} step="1" value={cash} onChange={e => setCash(e.target.value)} placeholder={String(order.totalAmount)}/></label>{cash && <p>お釣り <strong>{cashValid ? yen(received - order.totalAmount) : "お預かり額が不足しています"}</strong></p>}<button disabled={!enabled || busy || !cashValid} onClick={() => action("cash-payment")}><Check size={18}/>{busy ? "更新中…" : "現金を受領・会計完了"}</button></div>}
    <button className="square-button" disabled={!enabled || busy} onClick={() => {
      const ua = navigator.userAgent;
      const platform = /Android/i.test(ua) ? "android" : /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "ios" : null;
      if (!platform) { setError("Square決済はiPhone・iPad・Android端末から操作してください。"); return; }
      void action("square-start", { platform });
    }}><CreditCard/>{busy ? "準備中…" : "Square決済を準備"}</button><p className="fine-print">Square POSアプリとペアリング済みのリーダーを使用します</p></div>}
    {active && order.paymentStatus === "processing" && <div className="reconcile"><span className="status processing">Squareの決済結果を確認中</span>{launchUrl && <a className="button square-button wide" href={launchUrl} onClick={() => setLaunchUrl("")}>Square POSアプリを開く <CreditCard size={19}/></a>}<p>決済後は自動で戻ります。戻れない場合はSquareの取引履歴を確認してください。</p><label>Square取引ID（戻り結果がない場合）<input value={transactionId} onChange={e => setTransactionId(e.target.value)} autoComplete="off" placeholder="取引IDを入力"/></label><button className="secondary wide" disabled={!enabled || busy} onClick={() => action("square-reconcile", transactionId.trim() ? { transactionId: transactionId.trim() } : {})}>{busy ? "確認中…" : "決済結果を再確認"}</button><details><summary>決済しなかった場合</summary><p>Squareアプリで決済を終了し、取引履歴に売上がなく、オフラインの未送信決済もないことを確認してください。</p><label className="checkbox"><input type="checkbox" checked={noCharge} onChange={e => setNoCharge(e.target.checked)}/>請求されていないことを確認しました</label><button className="secondary wide" disabled={!enabled || busy || !noCharge || !!transactionId.trim()} onClick={() => action("square-reconcile", { confirmNoCharge: true })}>未会計に戻す</button></details></div>}
    {active && order.paymentStatus === "paid" && <div className="handoff"><div className="paid-banner"><Check size={22}/><span>{order.paymentMethod === "cash" ? "現金" : "Square"}でお会計済み</span></div><p>{order.kitchenStatus === "ready" ? "商品をお渡ししてから、下のボタンを押してください。" : "会計済みです。調理完了後に受け渡しできます。"}</p><button className="wide" disabled={!enabled || busy || order.kitchenStatus !== "ready"} onClick={() => setHandoffConfirm(true)}><PackageCheck/>{busy ? "更新中…" : "商品を手渡し・注文完了"}</button></div>}
    <ConfirmDialog open={handoffConfirm && canHandOff} title="商品をすべてお渡ししましたか？" confirmLabel="手渡し・注文完了" busy={busy}
      onCancel={() => setHandoffConfirm(false)}
      onConfirm={() => { setHandoffConfirm(false); void action("complete"); }}>
      <p><strong className="modal-number">{order.callNumber}</strong> ／ {order.items.reduce((sum, i) => sum + i.quantity, 0)} 点</p>
      <p>確定すると呼出表示と受付一覧から消えます。お渡し前に押さないでください。</p>
    </ConfirmDialog>
    {!active && <p className="paid-banner">{order.fulfillmentStatus === "cancelled" ? `キャンセル済み：${order.cancelReason || ""}` : "受け渡し済み・注文完了"}</p>}
    {active && order.paymentStatus === "unpaid" && <div className="cancel-order"><button className="secondary" disabled={!enabled || busy} onClick={() => setCancelConfirm(value => !value)}>注文をキャンセル</button>{cancelConfirm && <div className="cash-confirm"><p>{order.callNumber} ／ {yen(order.totalAmount)} の注文をキャンセルします。厨房にも確認してください。</p><label>キャンセル理由<input value={cancelReason} maxLength={200} onChange={event => setCancelReason(event.target.value)}/></label><button disabled={!enabled || busy || !cancelReason.trim()} onClick={() => action("cancel", { reason: cancelReason.trim() })}>キャンセルを確定</button></div>}</div>}
    {active && order.paymentStatus !== "unpaid" && <p className="fine-print">会計済み・決済確認待ちはキャンセルできません。決済確認待ちは上の手順で支払結果を確認してください。</p>}
  </>;
}
