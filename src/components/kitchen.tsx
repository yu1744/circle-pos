"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChefHat } from "lucide-react";
import { useLive, useOnline } from "@/hooks/use-live";
import { playSound, useSoundUnlock } from "@/lib/sound";
import { post } from "./session";
import { ConfirmDialog, Elapsed, Empty, LiveStatus, clockTime, useNow } from "./ui";
import { Pager } from "./pager";
import { usePaging } from "@/hooks/use-paging";
import type { Order } from "@/types/order";
/**
 * 伝票はページ送りにする。最低の高さで行数を決め、枠いっぱいに広げた伝票の品目欄に収まる品目数だけ表示し、
 * 残りは「ほか N 品」から確認する。収まる数は、実際の品目欄と品目1行の高さを測って決める（見出しや文字の大きさが変わってもずれない）。
 */
// 見出し・操作欄に加え、3品と「ほか」のボタンまで見える高さを確保する。
const TICKET_MIN_HEIGHT = 440;
/** 「ほか N 品を表示」のボタンの高さ（上の余白を含む）。CSS の .ticket-more と合わせる。 */
const MORE_HEIGHT = 50;
/** 注文からこの分数を過ぎた調理待ちの伝票は色を変え、遅れに気づけるようにする。 */
const TICKET_WARN_MINUTES = 10;
const TICKET_LATE_MINUTES = 20;
/** 届いてからこの間は「新着」の印を付ける。 */
const TICKET_NEW_MS = 60_000;
/** 調理待ちの品目を商品ごとに合計する。まとめて調理するときの目安にする（多い順）。 */
function queuedTotals(orders: Order[]) {
  const totals = new Map<string, { name: string; quantity: number }>();
  for (const item of orders.flatMap(order => order.items)) {
    const total = totals.get(item.productId) ?? { name: item.name, quantity: 0 };
    totals.set(item.productId, { ...total, quantity: total.quantity + item.quantity });
  }
  return [...totals.values()].sort((a, b) => b.quantity - a.quantity);
}
function useItemsFit() {
  const [element, ref] = useState<HTMLDivElement | null>(null);
  const [fit, setFit] = useState({ height: 0, row: 0 });
  useLayoutEffect(() => {
    if (!element) return;
    const measure = () => {
      const style = getComputedStyle(element);
      const row = (element.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0;
      setFit({ height: element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom), row });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  /** 品目が count 件のとき、何件を表示するか（残りは「ほか N 品」）。測れるまでは全件。 */
  const shown = (count: number) => {
    if (!fit.row || count * fit.row <= fit.height) return count;
    return Math.max(1, Math.floor((fit.height - MORE_HEIGHT) / fit.row));
  };
  return { ref, shown };
}
export function Kitchen() {
  const live = useLive("orders"); const online = useOnline();
  const soundReady = useSoundUnlock();
  const knownOrders = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (live.loading || live.error) return;
    const previous = knownOrders.current;
    knownOrders.current = new Set(live.data.map(order => order.id));
    if (previous && soundReady && live.data.some(order => order.kitchenStatus === "queued" && !previous.has(order.id))) playSound("scan");
  }, [live.data, live.loading, live.error, soundReady]);
  const [pending, setPending] = useState<string[]>([]); const [error, setError] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const guard = useRef(new Set<string>());
  const queued = live.data.filter(order => order.kitchenStatus === "queued");
  const tickets = [...queued, ...live.data.filter(order => order.kitchenStatus === "ready")];
  const totals = queuedTotals(queued);
  const now = useNow();
  const isNew = (order: Order) => !!now && order.kitchenStatus === "queued" && now - order.createdAt < TICKET_NEW_MS;
  const lateness = (order: Order) => { if (!now || order.kitchenStatus !== "queued") return ""; const minutes = (now - order.createdAt) / 60_000; return minutes >= TICKET_LATE_MINUTES ? "ticket-late" : minutes >= TICKET_WARN_MINUTES ? "ticket-warn" : ""; };
  // 確認中に別端末で状態が変わることがあるため、選択したIDから毎回最新の注文を引き直す。
  const undoTarget = tickets.find(order => order.id === confirming && order.kitchenStatus === "ready");
  // 対象が消えたら選択も捨てる。残しておくと、同じ注文が再び調理完了になったときに勝手に開く。
  useEffect(() => { if (confirming && !undoTarget) setConfirming(null); }, [confirming, undoTarget]);
  const paging = usePaging(tickets, { itemHeight: TICKET_MIN_HEIGHT, minWidth: 250, gap: 14 });
  // どの伝票も同じ高さなので、最初の伝票の品目欄で測る。
  const fit = useItemsFit();
  const [detail, setDetail] = useState<string | null>(null);
  const detailOrder = tickets.find(order => order.id === detail);
  async function run(order: Order) {
    if (guard.current.has(order.id)) return;
    const action = order.kitchenStatus === "ready" ? "undo-ready" : "ready";
    guard.current.add(order.id);
    setPending(value => [...value, order.id]); setError("");
    try { await post(`/api/orders/${order.id}/${action}`, action === "undo-ready" ? { readyAt: order.readyAt } : {}); playSound("complete"); } catch (e) { playSound("error"); setError((e as Error).message); }
    finally { guard.current.delete(order.id); setPending(value => value.filter(id => id !== order.id)); }
  }
  return <><div className="stats-row"><div className="stat active"><ChefHat/><span>調理待ち</span><strong>{queued.length}<small>件</small></strong></div><div className="stat"><Check/><span>呼出・受取待ち</span><strong>{live.data.length - queued.length}<small>件</small></strong></div>{totals.length > 0 && <div className="stat-totals" aria-label="調理待ちの品目の合計"><span>調理待ちの合計</span><ul>{totals.map(t => <li key={t.name}>{t.name}<b>{t.quantity}</b></li>)}</ul></div>}</div><LiveStatus {...live}/>{error && <p className="alert" role="alert">{error}</p>}<div className="section-title"><h2>届いた順に調理してください</h2><span>未決済でも調理できます</span></div>{!live.loading && !live.error && !tickets.length && <Empty title="受け渡し待ちの注文はありません">新しい注文が入ると、ここに表示されます。</Empty>}<div className="kitchen-grid paged" ref={paging.ref} style={paging.style}>{paging.visible.map((order, index) => { const shown = fit.shown(order.items.length); return <article className={`ticket ${order.kitchenStatus === "ready" ? "ticket-ready" : lateness(order)} ${isNew(order) ? "ticket-new" : ""}`} key={order.id}><header><div><span className="eyebrow">呼出番号{isNew(order) && <b className="new-tag">新着</b>}</span><h2 className="fuda">{order.callNumber}</h2><small className="order-date">受付 {clockTime(order.createdAt)}</small></div><span className="pill"><Elapsed since={order.createdAt}/></span></header><div className="ticket-items" ref={index === 0 ? fit.ref : undefined}>{order.items.slice(0, shown).map(item => <div key={item.rewardCouponCode ?? `${item.productId}:${item.optionId ?? ""}`}><span>{item.name}</span><strong>× {item.quantity}</strong></div>)}{order.items.length > shown && <button type="button" className="ticket-more" onClick={() => setDetail(order.id)}>ほか {order.items.length - shown} 品を表示</button>}</div><footer><span>{order.kitchenStatus === "ready" ? "調理完了・受け渡し待ち ／ " : ""}合計 {order.items.reduce((sum, i) => sum + i.quantity, 0)} 点</span><button disabled={!live.fresh || !online || pending.includes(order.id)} onClick={() => {
    if (order.kitchenStatus === "ready") { setConfirming(order.id); return; }
    void run(order);
  }}><Check size={19}/>{pending.includes(order.id) ? "更新中…" : order.kitchenStatus === "ready" ? "調理待ちに戻す" : "調理完了"}</button></footer></article>; })}</div>{tickets.length > 0 && <Pager page={paging.page} pageCount={paging.pageCount} onPrev={paging.prev} onNext={paging.next}/>}
  <ConfirmDialog open={!!detailOrder} title={`${detailOrder?.callNumber ?? ""} の注文内容`} confirmLabel="閉じる" hideCancel
    onCancel={() => setDetail(null)} onConfirm={() => setDetail(null)}>
    <div className="detail-items">{detailOrder?.items.map(item => <div key={item.rewardCouponCode ?? `${item.productId}:${item.optionId ?? ""}`}><span>{item.name}</span><b>× {item.quantity}</b></div>)}</div>
  </ConfirmDialog>
  <ConfirmDialog open={!!undoTarget} title="調理待ちに戻しますか？" confirmLabel="調理待ちに戻す" compact busy={!!undoTarget && pending.includes(undoTarget.id)}
    onCancel={() => setConfirming(null)}
    onConfirm={() => { if (undoTarget) void run(undoTarget); setConfirming(null); }}>
    <p><strong className="modal-number">{undoTarget?.callNumber}</strong> を調理待ちに戻します。</p>
    <p>呼出表示からも番号が消えるため、すでにお客様を呼んでいる場合は先に声をかけてください。</p>
  </ConfirmDialog></>;
}
