"use client";
import { useEffect, useRef, useState } from "react";
import { Check, ChefHat } from "lucide-react";
import { useLive, useOnline } from "@/hooks/use-live";
import { post } from "./session";
import { ConfirmDialog, Elapsed, Empty, LiveStatus } from "./ui";
import { Pager } from "./pager";
import { usePaging } from "@/hooks/use-paging";
import type { Order } from "@/types/order";
/**
 * 伝票はページ送りにする。最低の高さで行数を決め、枠いっぱいに広げた高さに収まる品目数だけ表示し、
 * 残りは「ほか N 品」から確認する。品目1行と、見出し・ボタンなどの高さはCSSに合わせた目安。
 */
const TICKET_MIN_HEIGHT = 330, TICKET_CHROME = 210, ITEM_HEIGHT = 54;
export function Kitchen() {
  const live = useLive("orders"); const online = useOnline();
  const [pending, setPending] = useState<string[]>([]); const [error, setError] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const guard = useRef(new Set<string>());
  const queued = live.data.filter(order => order.kitchenStatus === "queued");
  const tickets = [...queued, ...live.data.filter(order => order.kitchenStatus === "ready")];
  // 確認中に別端末で状態が変わることがあるため、選択したIDから毎回最新の注文を引き直す。
  const undoTarget = tickets.find(order => order.id === confirming && order.kitchenStatus === "ready");
  // 対象が消えたら選択も捨てる。残しておくと、同じ注文が再び調理完了になったときに勝手に開く。
  useEffect(() => { if (confirming && !undoTarget) setConfirming(null); }, [confirming, undoTarget]);
  const paging = usePaging(tickets, { itemHeight: TICKET_MIN_HEIGHT, minWidth: 250, gap: 14 });
  const TICKET_ITEMS = Math.max(2, Math.floor((paging.rowHeight - TICKET_CHROME) / ITEM_HEIGHT));
  const [detail, setDetail] = useState<string | null>(null);
  const detailOrder = tickets.find(order => order.id === detail);
  async function run(order: Order) {
    if (guard.current.has(order.id)) return;
    const action = order.kitchenStatus === "ready" ? "undo-ready" : "ready";
    guard.current.add(order.id);
    setPending(value => [...value, order.id]); setError("");
    try { await post(`/api/orders/${order.id}/${action}`, action === "undo-ready" ? { readyAt: order.readyAt } : {}); } catch (e) { setError((e as Error).message); }
    finally { guard.current.delete(order.id); setPending(value => value.filter(id => id !== order.id)); }
  }
  return <><div className="stats-row"><div className="stat active"><ChefHat/><span>調理待ち</span><strong>{queued.length}<small>件</small></strong></div><div className="stat"><Check/><span>呼出・受取待ち</span><strong>{live.data.length - queued.length}<small>件</small></strong></div></div><LiveStatus {...live}/>{error && <p className="alert" role="alert">{error}</p>}<div className="section-title"><h2>届いた順に調理してください</h2><span>未決済でも調理できます</span></div>{!live.loading && !live.error && !tickets.length && <Empty title="受け渡し待ちの注文はありません">新しい注文が入ると、ここに表示されます。</Empty>}<div className="kitchen-grid paged" ref={paging.ref} style={paging.style}>{paging.visible.map(order => <article className={`ticket ${order.kitchenStatus === "ready" ? "ticket-ready" : ""}`} key={order.id}><header><div><span className="eyebrow">呼出番号</span><h2>{order.callNumber}</h2><small className="order-date">{order.businessDate}</small></div><span className="pill"><Elapsed since={order.createdAt}/></span></header><div className="ticket-items">{order.items.slice(0, order.items.length > TICKET_ITEMS ? TICKET_ITEMS - 1 : TICKET_ITEMS).map(item => <div key={item.productId}><span>{item.name}</span><strong>× {item.quantity}</strong></div>)}{order.items.length > TICKET_ITEMS && <button type="button" className="ticket-more" onClick={() => setDetail(order.id)}>ほか {order.items.length - TICKET_ITEMS + 1} 品を表示</button>}</div><footer><span>{order.kitchenStatus === "ready" ? "調理完了・受け渡し待ち ／ " : ""}合計 {order.items.reduce((sum, i) => sum + i.quantity, 0)} 点</span><button disabled={!live.fresh || !online || pending.includes(order.id)} onClick={() => {
    if (order.kitchenStatus === "ready") { setConfirming(order.id); return; }
    void run(order);
  }}><Check size={19}/>{pending.includes(order.id) ? "更新中…" : order.kitchenStatus === "ready" ? "調理待ちに戻す" : "調理完了"}</button></footer></article>)}</div>{tickets.length > 0 && <Pager page={paging.page} pageCount={paging.pageCount} onPrev={paging.prev} onNext={paging.next}/>}
  <ConfirmDialog open={!!detailOrder} title={`${detailOrder?.callNumber ?? ""} の注文内容`} confirmLabel="閉じる" cancelLabel="戻る"
    onCancel={() => setDetail(null)} onConfirm={() => setDetail(null)}>
    <div className="detail-items">{detailOrder?.items.map(item => <div key={item.productId}><span>{item.name}</span><b>× {item.quantity}</b></div>)}</div>
  </ConfirmDialog>
  <ConfirmDialog open={!!undoTarget} title="調理待ちに戻しますか？" confirmLabel="調理待ちに戻す" busy={!!undoTarget && pending.includes(undoTarget.id)}
    onCancel={() => setConfirming(null)}
    onConfirm={() => { if (undoTarget) void run(undoTarget); setConfirming(null); }}>
    <p><strong className="modal-number">{undoTarget?.callNumber}</strong> を調理待ちに戻します。</p>
    <p>呼出表示からも番号が消えるため、すでにお客様を呼んでいる場合は先に声をかけてください。</p>
  </ConfirmDialog></>;
}
