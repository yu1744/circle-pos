"use client";
import { LoadingIndicator } from "./loading-indicator";
import { useEffect, useRef, useState } from "react";
import { Clock3, Minus, Plus, ShoppingBag, ArrowRight, Store, Ticket, Trash2 } from "lucide-react";
import { useLive, useOnline } from "@/hooks/use-live";
import { useRegisterState } from "@/hooks/use-register";
import { useWaitEstimate } from "@/hooks/use-wait";
import { useStoreSettings } from "@/hooks/use-store";
import { displayPrice, orderAmounts, rateOf } from "@/lib/orders/tax";
import { soldOut } from "@/lib/products/domain";
import { usePaging } from "@/hooks/use-paging";
import { Pager } from "./pager";
import { ApiError, post } from "./session";
import { ConfirmDialog, Empty, LiveStatus, yen } from "./ui";
import { cartSchema } from "@/lib/orders/domain";
import { usePrintResult } from "@/hooks/use-print-result";
import { playSound, useSoundUnlock } from "@/lib/sound";
import { TicketTrouble } from "./kiosk-ticket";
import { CampaignBadge, CampaignCouponNotice } from "./kiosk-campaign";

/** 注文の結果。printJobId は番号札の印刷予約（印刷できたかを確かめる）。 */
type Receipt = { id: string; callNumber: string; printing?: boolean; printJobId?: string | null; printProblem?: string | null; /** 購入時の自動発券で出たクーポン（割引の表示）。 */ coupon?: string };
type Pending = { requestId: string; items: { productId: string; quantity: number }[] };
/** お客様が選びかけたまま離れたとき、次のお客様に前の商品が残らないよう、操作がなければ確認を出してから最初に戻す。 */
const IDLE_SECONDS = 60;
const IDLE_COUNTDOWN = 15;
function useIdleReset(active: boolean, onReset: () => void) {
  const [left, setLeft] = useState<number | null>(null);
  const last = useRef(0);
  const reset = useRef(onReset);
  useEffect(() => { reset.current = onReset; });
  useEffect(() => {
    setLeft(null);
    if (!active) return;
    last.current = Date.now();
    const touch = () => { last.current = Date.now(); };
    document.addEventListener("pointerdown", touch, true);
    document.addEventListener("keydown", touch, true);
    const timer = setInterval(() => {
      const idle = (Date.now() - last.current) / 1000;
      if (idle < IDLE_SECONDS) { setLeft(null); return; }
      const rest = Math.ceil(IDLE_SECONDS + IDLE_COUNTDOWN - idle);
      if (rest > 0) { setLeft(rest); return; }
      setLeft(null); reset.current();
    }, 1000);
    return () => { clearInterval(timer); document.removeEventListener("pointerdown", touch, true); document.removeEventListener("keydown", touch, true); };
  }, [active]);
  return { left, keep: () => { last.current = Date.now(); setLeft(null); } };
}
export function Kiosk() {
  const live = useLive("products");
  // 外税の店舗では、商品は税抜で登録してある。お客様に見せる価格は税込（総額表示）にし、税抜を小さく添える。
  const { taxMode } = useStoreSettings();
  const withTax = (price: number, product?: { taxRate?: number }) => displayPrice(price, rateOf(product ?? {}), taxMode);
  const online = useOnline();
  // お客様が画面に触れたら音を出せるようにする（注文完了の音のため）。
  useSoundUnlock();
  const register = useRegisterState();
  const waitMinutes = useWaitEstimate();
  const [category, setCategory] = useState("");
  const visibleProducts = live.data.filter(p => !p.isHidden);
  const categories = [...new Set(visibleProducts.map(p => p.category || "未分類"))];
  const activeCategory = categories.includes(category) ? category : "";
  const [cart, setCart] = useState<Record<string, number>>({});
  // 商品一覧はスクロールさせずページ送りにする。カードの高さは揃え、画像のある商品が1つでもあれば画像の分を取る。
  const shown = visibleProducts.filter(p => !activeCategory || (p.category || "未分類") === activeCategory);
  const paging = usePaging(shown, { itemHeight: visibleProducts.some(p => p.imageUrl) ? 260 : 150, minWidth: 220, gap: 12 }, activeCategory);
  const [pending, setPending] = useState<Pending | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const printResult = usePrintResult(receipt?.printJobId ?? null);
  // プリンタがオンなのに印刷できない（未設定・未接続）とサーバーが返したときは、待たずに失敗として扱う。
  const print = receipt?.printProblem ? "failed" : printResult;
  // 番号札の印刷を確かめている間と、印刷できなかった（スタッフ対応待ちの）間は、注文画面へ戻らない。
  const waiting = print === "printing" || print === "failed";
  const [confirming, setConfirming] = useState(false);
  const [remaining, setRemaining] = useState(8);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const guard = useRef(false);
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    try {
      const value = sessionStorage.getItem("krc-pending-order");
      if (value) {
        const saved = cartSchema.parse(JSON.parse(value));
        setPending(saved); setCart(Object.fromEntries(saved.items.map(i => [i.productId, i.quantity])));
        setError("前回の注文結果が未確認です。「注文結果を確認」で同じ注文を再確認してください。");
      }
    } catch { setError("端末の保存領域を利用できません。ブラウザ設定を確認してください。"); }
    setRestored(true);
  }, []);
  const finish = () => { setReceipt(null); setCart({}); setRemaining(8); };
  useEffect(() => {
    if (!receipt || waiting) return;
    setRemaining(8);
    const timer = setInterval(() => setRemaining(value => value - 1), 1000);
    const reset = setTimeout(finish, 8000);
    return () => { clearInterval(timer); clearTimeout(reset); };
  }, [receipt, waiting]);
  const entries = Object.entries(cart).filter(([, qty]) => qty > 0);
    // 合計はサーバーと同じ計算（外税は税率ごとに消費税を足して切り捨て）で出す。
  const total = orderAmounts(entries.map(([id, qty]) => { const product = live.data.find(p => p.id === id); return { productId: id, name: "", price: product?.price ?? 0, quantity: qty, taxRate: rateOf(product ?? {}) }; }), 0, taxMode).total;
  const count = entries.reduce((sum, [, qty]) => sum + qty, 0);
  // 残数を登録している商品は、残数より多くカートに入れられない。
  const limit = (id: string) => { const stock = live.data.find(p => p.id === id)?.stock; return typeof stock === "number" ? Math.min(20, stock) : 20; };
  const invalid = entries.some(([id, qty]) => { const p = live.data.find(p => p.id === id && !p.isHidden); return !p || soldOut(p) || qty > limit(id); });
  // 結果未確認の注文や送信中は、消すと注文が二重になるおそれがあるので戻さない。
  const idle = useIdleReset((count > 0 || confirming) && !pending && !busy && !receipt, () => { setCart({}); setConfirming(false); setCategory(""); setError(""); });
  function change(id: string, delta: number) { if (!pending && !busy) setCart(value => ({ ...value, [id]: Math.max(0, Math.min(limit(id), (value[id] || 0) + delta)) })); }
  async function submit() {
    if (guard.current) return;
    guard.current = true; setBusy(true); setError("");
    try {
      const request = pending ?? { requestId: crypto.randomUUID(), items: entries.map(([productId, quantity]) => ({ productId, quantity })) };
      sessionStorage.setItem("krc-pending-order", JSON.stringify(request)); setPending(request);
      const result = await post<Receipt>("/api/orders", request);
      // 注文が確定して呼出番号が出る瞬間に、明るい音で知らせる。
      sessionStorage.removeItem("krc-pending-order"); setPending(null); setReceipt(result); playSound("complete"); setConfirming(false); setRemaining(8);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 400 || e.status === 409)) {
        sessionStorage.removeItem("krc-pending-order"); setPending(null); setConfirming(false); setError(e.message);
      } else setError((e as Error).message + " 注文を追加せず、同じボタンで結果を再確認してください。");
    }
    finally { guard.current = false; setBusy(false); }
  }
  if (receipt) return <section className="receipt order-done" aria-live="polite"><DoneMark/><p className="eyebrow">注文受付完了</p><h2>ご注文を受け付けました</h2><p>あなたの呼出番号</p><strong className="receipt-number fuda fuda-bold">{receipt.callNumber}</strong>{receipt.coupon && <CampaignCouponNotice label={receipt.coupon}/>}{print === "failed" ? <TicketTrouble order={{ id: receipt.id, callNumber: receipt.callNumber }} problem={receipt.printProblem} onReprinted={printJobId => setReceipt({ ...receipt, printJobId, printProblem: null })} onFinished={finish}/>
    : print === "printing" ? <LoadingIndicator description="番号札を印刷しています…" overlay={false}/>
    : receipt.printing ? <><p className="ticket-notice"><Ticket size={26}/><b>番号札をお取りになり、お呼出しまでお待ちください</b></p><p>番号札の QR をスマートフォンで読み取ると、待ち状況を確認できます。<br/><b>お会計（{yen(total)}）は商品のお受け取り時です。</b></p></> : <p>番号を覚えて、お呼出しまでお待ちください。<br/><b>お会計（{yen(total)}）は商品のお受け取り時です。</b></p>}{waitMinutes !== null && print !== "failed" && <p className="wait-estimate"><Clock3 size={20}/>調理完了まで 約{waitMinutes}分（目安）</p>}{!waiting && <div className="return-timer"><span className="pill">{Math.max(0, remaining)}秒後に注文画面へ戻ります</span><span className="return-bar" aria-hidden="true"><i/></span></div>}</section>;
  // 結果未確認の注文があるときは、その確認を優先する（サーバー側で同じ注文として扱われる）。
  if (!register.loading && !register.data?.sessionId && !pending) return <section className="kiosk-closed" role="status"><Store size={72} strokeWidth={1.5}/><h2>ただいま準備中です</h2><p>{register.error ? "受付状況を確認できません。スタッフにお声がけください。" : "注文の受付開始まで、しばらくお待ちください。"}</p></section>;
  if (confirming) return <section className="order-confirm management-panel"><h2>ご注文内容の確認</h2><p>商品・数量・合計金額をご確認ください。まだ注文は確定していません。</p><LiveStatus {...live} loadingMessage="商品データを読み込んでいます…"/><div className="detail-items">{entries.map(([id, quantity]) => { const product = live.data.find(p => p.id === id); return <div key={id}><span>{product?.name || "販売終了の商品"}<small>× {quantity}</small></span><b>{yen(withTax((product?.price ?? 0) * quantity, product))}</b></div>; })}</div><div className="cart-total"><span>合計（税込）</span><strong>{yen(total)}</strong></div>{invalid && <p className="alert">販売終了の商品があります。商品選択に戻って確認してください。</p>}{error && <p className="alert" role="alert">{error}</p>}<div className="payment-actions"><button disabled={busy || !!pending} className="secondary" onClick={() => setConfirming(false)}>商品選択に戻る</button><button disabled={busy || !online || !restored || !count || (!pending && (!live.fresh || invalid))} onClick={submit}>{busy ? "注文を確認しています…" : pending ? "注文結果を確認" : "注文を確定する"}</button></div><p className="fine-print">お支払いは受付・レジでお願いします。</p><ConfirmDialog open={idle.left !== null} title="ご注文を続けますか？" confirmLabel="注文を続ける" hideCancel compact onCancel={idle.keep} onConfirm={idle.keep}><p className="idle-countdown"><strong>{idle.left}</strong>秒</p><p>しばらく操作がないため、まもなく選んだ商品を取り消して最初の画面に戻ります。続ける場合はボタンを押してください。</p></ConfirmDialog></section>;
  return <><div className="notice"><span className="pill">後払い</span><p>商品を選んで注文すると、呼出番号が発行されます。</p>{waitMinutes !== null && <span className="wait-estimate"><Clock3 size={18}/>ただいま調理完了まで 約{waitMinutes}分</span>}</div><LiveStatus {...live} loadingMessage="商品データを読み込んでいます…"/><div className="kiosk-layout"><section><div className="section-title"><h2>商品一覧</h2><span>{visibleProducts.filter(p => !soldOut(p)).length} 商品</span></div>{!live.loading && !visibleProducts.length && <Empty title="メニューを準備しています">販売開始までしばらくお待ちください。</Empty>}<div className="category-filter" aria-label="商品カテゴリ"><button className={!activeCategory ? "" : "secondary"} onClick={() => setCategory("")}>すべて</button>{categories.map(c => <button key={c} className={activeCategory === c ? "" : "secondary"} onClick={() => setCategory(c)}>{c}</button>)}</div><div className="product-grid paged" ref={paging.ref} style={paging.style}>{paging.visible.map((product) => <button className={`product-card ${soldOut(product) ? "sold-out" : ""}`} key={product.id} disabled={soldOut(product) || !live.fresh || !online || !!pending || busy || (cart[product.id] || 0) >= limit(product.id)} onClick={() => change(product.id, 1)}>{product.imageUrl && <span className="product-art"><img src={product.imageUrl} alt="" referrerPolicy="no-referrer"/></span>}<span className="product-info"><span className="product-name">{product.name}</span>{soldOut(product) ? <span className="status unpaid">売り切れ</span> : typeof product.stock === "number" && product.stock <= 10 && <span className="status stock-left">残り{product.stock}</span>}{product.couponExcluded && <span className="coupon-excluded">クーポン対象外</span>}<CampaignBadge productId={product.id}/><span className="product-bottom"><strong>{yen(withTax(product.price, product))}<small>税込</small></strong>{taxMode === "exclusive" && <small className="product-price-excluded">（税抜 {yen(product.price)}）</small>}</span></span>{(cart[product.id] || 0) > 0 && <span className="product-count">{cart[product.id]}<small>点</small></span>}</button>)}</div>{shown.length > 0 && <Pager page={paging.page} pageCount={paging.pageCount} onPrev={paging.prev} onNext={paging.next}/>}</section><aside className="cart-panel"><div className="section-title"><h2><ShoppingBag size={22}/> ご注文内容</h2><span className="count">{count}</span>{count > 0 && <button type="button" className="text-button cart-clear" disabled={!!pending || busy} onClick={() => setCart({})}><Trash2 size={16}/>すべて取消</button>}</div>{!count && <p className="cart-empty">商品が選択されていません。</p>}<div className="cart-lines">{entries.map(([id, qty]) => { const product = live.data.find(p => p.id === id); return <div className="cart-line" key={id}><div><h3>{product?.name || "商品を確認中"}</h3><strong>{yen(withTax((product?.price || 0) * qty, product))}</strong></div><div className="stepper"><button aria-label={`${product?.name}を1点減らす`} onClick={() => change(id, -1)} disabled={!!pending || busy}><Minus size={16}/></button><span>{qty}</span><button aria-label={`${product?.name}を1点増やす`} onClick={() => change(id, 1)} disabled={!!pending || busy || qty >= limit(id)}><Plus size={16}/></button></div></div>; })}</div><div className="cart-total"><span>合計<small>（税込）</small></span><strong>{yen(total)}</strong></div>{invalid && <p className="alert">販売終了の商品をカートから外してください。</p>}{error && <p className="alert" role="alert">{error}</p>}<button className="wide" onClick={() => { if (pending) void submit(); else setConfirming(true); }} disabled={!restored || !online || busy || !count || (!pending && (!live.fresh || invalid))}>{busy ? "注文を確認しています…" : pending ? "注文結果を確認" : "注文内容を確認する"}<ArrowRight size={20}/></button></aside></div><ConfirmDialog open={idle.left !== null} title="ご注文を続けますか？" confirmLabel="注文を続ける" hideCancel compact onCancel={idle.keep} onConfirm={idle.keep}><p className="idle-countdown"><strong>{idle.left}</strong>秒</p><p>しばらく操作がないため、まもなく選んだ商品を取り消して最初の画面に戻ります。続ける場合はボタンを押してください。</p></ConfirmDialog></>;
}

/** 注文完了のマーク。円を描いてからチェックを描き、まわりに粒が広がる（動きを減らす設定のときは静止表示）。 */
function DoneMark() {
  return <span className="done-mark" aria-hidden="true">
    {Array.from({ length: 12 }, (_, i) => <i key={i} className="done-spark" style={{ ["--angle" as string]: `${i * 30}deg`, ["--delay" as string]: `${0.55 + (i % 3) * 0.05}s` }}/>)}
    <svg viewBox="0 0 96 96" width="96" height="96"><circle className="done-ring" cx="48" cy="48" r="42"/><path className="done-check" d="M28 50 l13 13 l27 -29"/></svg>
  </span>;
}
