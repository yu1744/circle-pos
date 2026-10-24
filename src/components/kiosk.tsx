"use client";
import { KioskRecommendations } from "./kiosk-recommendations";
import { useRecommendations } from "@/hooks/use-recommendations";
import { recommendedProducts } from "@/lib/recommendations/domain";
import { LotteryWin } from "./lottery-win";
import { KioskOptions } from "./kiosk-options";
import { WelcomeScreen } from "./welcome-screen";
import { LoadingIndicator } from "./loading-indicator";
import { useEffect, useRef, useState } from "react";
import { Clock3, Minus, Plus, ShoppingBag, ArrowRight, Store, Ticket, Trash2 } from "lucide-react";
import { useLive, useOnline } from "@/hooks/use-live";
import { useRegisterState } from "@/hooks/use-register";
import { useWaitEstimate } from "@/hooks/use-wait";
import { useStoreSettings } from "@/hooks/use-store";
import { displayPrice, orderAmounts, rateOf } from "@/lib/orders/tax";
import { salePriceOf, soldOut, unitPrice } from "@/lib/products/domain";
import { usePaging } from "@/hooks/use-paging";
import { ProductPrice } from "./product-price";
import { Pager } from "./pager";
import { ApiError, post } from "./session";
import { ConfirmDialog, Empty, LiveStatus, yen } from "./ui";
import { cartLineFromKey, cartLineKey } from "@/lib/products/options";
import { cartSchema } from "@/lib/orders/domain";
import { usePrintResult } from "@/hooks/use-print-result";
import { playSound, useSoundUnlock } from "@/lib/sound";
import { TicketTrouble } from "./kiosk-ticket";
import { useReportCustomerAlert } from "@/hooks/use-customer-alert";
import { CampaignBadge, CampaignCouponNotice } from "./kiosk-campaign";

/** 注文の結果。printJobId は番号札の印刷予約（印刷できたかを確かめる）。 */
type Receipt = { id: string; callNumber: string; kitchenStatus?: "queued" | "ready"; printing?: boolean; printJobId?: string | null; printProblem?: string | null; /** 購入時の自動発券で出たクーポン（割引の表示）。 */ coupon?: string; coupons?: string[]; couponCount?: number; lottery?: { code: string; label: string; printJobId: string } | null };
type Pending = { requestId: string; items: { productId: string; optionId?: string; quantity: number }[] };
/** お客様が選びかけたまま離れたとき、次のお客様に前の商品が残らないよう、操作がなければ確認を出してから最初に戻す。 */
const IDLE_SECONDS = 60;
const IDLE_COUNTDOWN = 15;
function useIdleReset(active: boolean, warn: boolean, onReset: () => void) {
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
      const rest = Math.ceil(IDLE_SECONDS + (warn ? IDLE_COUNTDOWN : 0) - idle);
      if (rest > 0) { setLeft(rest); return; }
      setLeft(null); reset.current();
    }, 1000);
    return () => { clearInterval(timer); document.removeEventListener("pointerdown", touch, true); document.removeEventListener("keydown", touch, true); };
  }, [active, warn]);
  return { left, keep: () => { last.current = Date.now(); setLeft(null); } };
}
export function Kiosk() {
  const live = useLive("products");
  // 外税の店舗では、商品は税抜で登録してある。お客様に見せる価格は税込（総額表示）にし、税抜を小さく添える。
  const { taxMode, name: storeName } = useStoreSettings();
  const withTax = (price: number, product?: { taxRate?: number }) => displayPrice(price, rateOf(product ?? {}), taxMode);
  const online = useOnline();
  // お客様が画面に触れたら音を出せるようにする（注文完了の音のため）。
  useSoundUnlock();
  const register = useRegisterState();
  const waitMinutes = useWaitEstimate();
  const recommendations = useRecommendations();
  const [category, setCategory] = useState("");
  const [welcome, setWelcome] = useState(false);
  const visibleProducts = live.data.filter(p => !p.isHidden);
  const categories = [...new Set(visibleProducts.map(p => p.category || "未分類"))];
  const activeCategory = categories.includes(category) ? category : "";
  const [cart, setCart] = useState<Record<string, number>>({});
  const [optionProductId, setOptionProductId] = useState<string | null>(null);
  const [optionId, setOptionId] = useState("");
  // 商品一覧はスクロールさせずページ送りにする。カードの高さは揃え、画像のある商品が1つでもあれば画像の分を取る。
  const shown = visibleProducts.filter(p => !activeCategory || (p.category || "未分類") === activeCategory);
  const hasProductImages = visibleProducts.some(p => p.imageUrl);
  const paging = usePaging(shown, { itemHeight: hasProductImages ? 400 : 280, minWidth: 220, gap: 12, fillRows: false }, `${activeCategory}:${welcome}`);
  const [pending, setPending] = useState<Pending | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const printResult = usePrintResult(receipt?.printJobId ?? null);
  const lotteryPrint = usePrintResult(receipt?.lottery?.printJobId ?? null);
  // プリンタがオンなのに印刷できない（未設定・未接続）とサーバーが返したときは、待たずに失敗として扱う。
  const print = receipt?.printProblem ? "failed" : printResult;
  // 番号札の印刷を確かめている間と、印刷できなかった（スタッフ対応待ちの）間は、注文画面へ戻らない。
  const waiting = print === "printing" || print === "failed" || lotteryPrint === "printing";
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
        setPending(saved); setCart(Object.fromEntries(saved.items.map(i => [cartLineKey(i), i.quantity])));
        setError("前回の注文結果が未確認です。「注文結果を確認」で同じ注文を再確認してください。");
      }
    } catch { setError("端末の保存領域を利用できません。ブラウザ設定を確認してください。"); }
    setRestored(true);
  }, []);
  useReportCustomerAlert("kiosk", !online ? "ネットワーク接続が切れています。" : live.error || register.error || (print === "failed" ? "番号札を印刷できませんでした。プリンタとセルフ注文端末を確認してください。" : pending && error ? error : ""), receipt?.callNumber);
  useReportCustomerAlert("kiosk", lotteryPrint === "failed" ? "当選した抽選券を印刷できませんでした。クーポン一覧から再印刷してください。" : "", receipt?.callNumber);
  const finish = () => { setReceipt(null); setCart({}); setRemaining(8); };
  useEffect(() => {
    if (!receipt || waiting) return;
    setRemaining(8);
    const timer = setInterval(() => setRemaining(value => value - 1), 1000);
    const reset = setTimeout(finish, 8000);
    return () => { clearInterval(timer); clearTimeout(reset); };
  }, [receipt, waiting]);
  const entries = Object.entries(cart).filter(([, qty]) => qty > 0);
  const quantityOfProduct = (productId: string) => entries.reduce((sum, [key, quantity]) => sum + (cartLineFromKey(key).productId === productId ? quantity : 0), 0);
  const entryProduct = (key: string) => {
    const { productId, optionId } = cartLineFromKey(key);
    const product = live.data.find(product => product.id === productId);
    if (!product) return undefined;
    const option = optionId ? product.options?.find(option => option.id === optionId) : undefined;
    return { ...product, name: option ? `${product.name}（${option.name}）` : product.name, price: unitPrice(product) + (option?.price ?? 0), invalidOption: !!optionId && !option };
  };
    // 合計はサーバーと同じ計算（外税は税率ごとに消費税を足して切り捨て）で出す。
  const total = orderAmounts(entries.map(([key, quantity]) => { const product = entryProduct(key); return { productId: key, name: "", price: product?.price ?? 0, quantity, taxRate: rateOf(product ?? {}) }; }), 0, taxMode).total;
  const count = entries.reduce((sum, [, qty]) => sum + qty, 0);
  const productLimit = (id: string) => { const stock = live.data.find(p => p.id === id)?.stock; return typeof stock === "number" ? Math.min(20, stock) : 20; };
  const limit = (key: string) => { const { productId } = cartLineFromKey(key); return Math.max(0, productLimit(productId) - quantityOfProduct(productId) + (cart[key] ?? 0)); };
  const invalid = entries.some(([key]) => { const product = entryProduct(key); return !product || product.isHidden || product.invalidOption || soldOut(product) || quantityOfProduct(product.id) > productLimit(product.id); });
  const optionProduct = live.data.find(product => product.id === optionProductId);
  // 結果未確認の注文や送信中は、消すと注文が二重になるおそれがあるので戻さない。
  const idle = useIdleReset(restored && !!register.data?.sessionId && !welcome && !pending && !busy && !receipt, count > 0 || confirming, () => { setCart({}); setConfirming(false); setCategory(""); setError(""); setWelcome(true); });
  function change(id: string, delta: number) { if (!pending && !busy) setCart(value => ({ ...value, [id]: Math.max(0, Math.min(limit(id), (value[id] || 0) + delta)) })); }
  async function submit() {
    if (guard.current) return;
    guard.current = true; setBusy(true); setError("");
    try {
      const request = pending ?? { requestId: crypto.randomUUID(), items: entries.map(([key, quantity]) => ({ ...cartLineFromKey(key), quantity })) };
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
  if (receipt) return <section key="receipt" className={`receipt order-done kiosk-screen-arrive ${receipt.lottery ? "order-done-winner" : ""}`} aria-live="polite"><DoneMark/><p className="eyebrow">注文受付完了</p><h2>ご注文を受け付けました</h2><p>あなたの呼出番号</p><strong className="receipt-number fuda fuda-bold">{receipt.callNumber}</strong>{receipt.lottery && <LotteryWin label={receipt.lottery.label} extraCoupons={receipt.couponCount ?? receipt.coupons?.length ?? (receipt.coupon ? 1 : 0)} printing={print === "printing" || lotteryPrint === "printing"} failed={print === "failed" || lotteryPrint === "failed"}/>}{receipt.coupon && <CampaignCouponNotice label={receipt.coupon}/>} {print === "failed" ? <TicketTrouble order={{ id: receipt.id, callNumber: receipt.callNumber }} problem={receipt.printProblem} onReprinted={printJobId => setReceipt({ ...receipt, printJobId, printProblem: null })} onFinished={finish}/>
    : print === "printing" ? <LoadingIndicator description="番号札を印刷しています…" overlay={false}/>
    : receipt.printing ? <><p className="ticket-notice"><Ticket size={26}/><b>{receipt.kitchenStatus === "ready" ? "番号札をお取りになり、レジへお越しください" : "番号札をお取りになり、お呼出しまでお待ちください"}</b></p><p>番号札の QR をスマートフォンで読み取ると、待ち状況を確認できます。<br/><b>お会計（{yen(total)}）は商品のお受け取り時です。</b></p></> : <p>{receipt.kitchenStatus === "ready" ? "商品をお渡しできます。番号を覚えて、レジへお越しください。" : "番号を覚えて、お呼出しまでお待ちください。"}<br/><b>お会計（{yen(total)}）は商品のお受け取り時です。</b></p>}{receipt.kitchenStatus !== "ready" && waitMinutes !== null && print !== "failed" && <p className="wait-estimate"><Clock3 size={20}/>調理完了まで 約{waitMinutes}分（目安）</p>}{!waiting && <div className="return-timer"><span className="pill">{Math.max(0, remaining)}秒後に注文画面へ戻ります</span><span className="return-bar" aria-hidden="true"><i/></span></div>}</section>;
  // 結果未確認の注文があるときは、その確認を優先する（サーバー側で同じ注文として扱われる）。
  if (!register.loading && !register.data?.sessionId && !pending) return <section className="kiosk-closed" role="status"><Store size={72} strokeWidth={1.5}/><h2>ただいま準備中です</h2><p>{register.error ? "受付状況を確認できません。スタッフにお声がけください。" : "注文の受付開始まで、しばらくお待ちください。"}</p></section>;
  if (welcome && !pending) return <WelcomeScreen mode="kiosk" storeName={storeName} waitMinutes={waitMinutes} onStart={() => setWelcome(false)}/>;
  const optionsDialog = (<ConfirmDialog open={!!optionProduct} title={`${optionProduct?.name ?? "商品"}のオプション`} confirmLabel="この内容で追加" cancelLabel="戻る" compact confirmDisabled={!online || !live.fresh || !!pending || busy || !optionProduct || soldOut(optionProduct) || quantityOfProduct(optionProduct.id) >= productLimit(optionProduct.id) || (!!optionId && !optionProduct.options?.some(option => option.id === optionId))} onCancel={() => setOptionProductId(null)} onConfirm={() => { if (optionProduct) change(cartLineKey({ productId: optionProduct.id, ...(optionId ? { optionId } : {}) }), 1); setOptionProductId(null); }}>
      {optionProduct && <KioskOptions product={optionProduct} selectedId={optionId} onChange={setOptionId} priceOf={extra => withTax(unitPrice(optionProduct) + extra, optionProduct)}/>}
    </ConfirmDialog>);
  const suggested = recommendedProducts(live.data, entries.map(([id]) => cartLineFromKey(id).productId), recommendations.rules);
  if (confirming) return <>{optionsDialog}<section key="confirm" className={`order-confirm management-panel kiosk-screen-forward ${suggested.length ? "order-confirm-recommended" : ""}`}><OrderSteps step={2}/><h2>ご注文内容の確認</h2><p>商品・数量・合計金額をご確認ください。まだ注文は確定していません。</p><LiveStatus {...live} loadingMessage="商品データを読み込んでいます…"/>
    <div className="kiosk-confirm-layout"><div className="kiosk-confirm-order"><div className="detail-items">{entries.map(([id, quantity]) => { const product = entryProduct(id); return <div key={id}><span>{product?.name || "販売終了の商品"}<small>× {quantity}</small></span><b>{yen(withTax((product?.price ?? 0) * quantity, product))}</b></div>; })}</div><div className="cart-total"><span>合計（税込）</span><strong>{yen(total)}</strong></div>{invalid && <p className="alert">販売終了の商品があります。商品選択に戻って確認してください。</p>}{error && <p className="alert" role="alert">{error}</p>}<div className="payment-actions"><button disabled={busy || !!pending} className="secondary" onClick={() => setConfirming(false)}>商品選択に戻る</button><button disabled={busy || !online || !restored || !count || (!pending && (!live.fresh || invalid))} onClick={submit}>{busy ? "注文を確認しています…" : pending ? "注文結果を確認" : "注文を確定する"}</button></div><p className="fine-print">お支払いは商品のお受け取り時に、レジでお願いします。</p></div><KioskRecommendations products={suggested} disabled={busy || !!pending || !online || !live.fresh} priceOf={withTax} onAdd={product => { if (product.options?.length) { setOptionProductId(product.id); setOptionId(""); } else change(product.id, 1); }}/></div>
    <ConfirmDialog open={idle.left !== null} title="ご注文を続けますか？" confirmLabel="注文を続ける" hideCancel compact onCancel={idle.keep} onConfirm={idle.keep}><p className="idle-countdown"><strong>{idle.left}</strong>秒</p><p>しばらく操作がないため、まもなく選んだ商品を取り消して最初の画面に戻ります。続ける場合はボタンを押してください。</p></ConfirmDialog></section></>;
  return <>{optionsDialog}<div className="kiosk-welcome"><div><h2>いらっしゃいませ</h2><p>お好きな商品をタッチしてお選びください。</p></div><div className="kiosk-payment-note"><ShoppingBag size={22}/><span>お会計は商品のお受け取り時に{waitMinutes !== null && <small><Clock3 size={16}/>ただいまのお待ち時間 約{waitMinutes}分</small>}</span></div></div><OrderSteps step={1}/><LiveStatus {...live} loadingMessage="商品データを読み込んでいます…"/><div className="kiosk-layout kiosk-screen-back"><section><div className="section-title"><h2>メニュー</h2>{paging.pageCount > 1 ? <button type="button" className="kiosk-more-products" onClick={paging.page < paging.pageCount - 1 ? paging.next : paging.prev}><span>全{shown.length}品・{paging.pageCount}ページあります</span><strong>{paging.page < paging.pageCount - 1 ? "次の商品を見る →" : "← 前の商品を見る"}</strong></button> : <span>タッチで1点追加</span>}</div>{!live.loading && !visibleProducts.length && <Empty title="メニューを準備しています">販売開始までしばらくお待ちください。</Empty>}<div className="category-filter" aria-label="商品カテゴリ"><button className={!activeCategory ? "" : "secondary"} aria-pressed={!activeCategory} onClick={() => setCategory("")}>すべて</button>{categories.map(c => <button key={c} className={activeCategory === c ? "" : "secondary"} aria-pressed={activeCategory === c} onClick={() => setCategory(c)}>{c}</button>)}</div><div className="product-grid paged" ref={paging.ref} style={paging.style}>{paging.visible.map((product) => <button className={`product-card ${soldOut(product) ? "sold-out" : ""} ${quantityOfProduct(product.id) > 0 ? "selected" : ""}`} key={`${activeCategory}:${paging.page}:${product.id}`} disabled={soldOut(product) || !live.fresh || !online || !!pending || busy || quantityOfProduct(product.id) >= productLimit(product.id)} onClick={() => { if (product.options?.length) { setOptionProductId(product.id); setOptionId(""); } else change(product.id, 1); }}>{hasProductImages && <span className={`product-art ${product.imageUrl ? "" : "product-art-placeholder"}`} aria-hidden="true">{product.imageUrl ? <img src={product.imageUrl} alt="" referrerPolicy="no-referrer"/> : <><ShoppingBag size={34} strokeWidth={1.2}/><span>{product.category || "メニュー"}</span></>}</span>}<span className="product-info"><span className={`product-name ${!hasProductImages ? "product-name-no-art" : ""}`}>{product.name}</span>{soldOut(product) ? <span className="status unpaid">売り切れ</span> : typeof product.stock === "number" && product.stock <= 10 && <span className="status stock-left">残り{product.stock}</span>}{product.couponExcluded && <span className="coupon-excluded"><Ticket size={16} aria-hidden="true"/>クーポン対象外</span>}<CampaignBadge productId={product.id}/><span className="product-bottom"><span className="product-price"><ProductPrice product={{ price: withTax(product.price, product), salePrice: salePriceOf(product) === null ? null : withTax(unitPrice(product), product) }} tax/>{taxMode === "exclusive" && <small className="product-price-excluded">（税抜 {yen(unitPrice(product))}）</small>}</span>{!soldOut(product) && <span className="product-add" aria-hidden="true"><Plus size={22}/></span>}</span></span>{quantityOfProduct(product.id) > 0 && <span key={quantityOfProduct(product.id)} className="product-count"><span className="product-count-label">選択中</span>{quantityOfProduct(product.id)}<small>点</small></span>}</button>)}</div>{shown.length > 0 && <Pager page={paging.page} pageCount={paging.pageCount} onPrev={paging.prev} onNext={paging.next} remainingItems={paging.page < paging.pageCount - 1 ? shown.length - (paging.page + 1) * paging.visible.length : 0}/>}</section><aside className="cart-panel"><div className="section-title"><h2><ShoppingBag size={22}/> ご注文内容</h2><span className="count" aria-live="polite">{count}点</span>{count > 0 && <button type="button" className="text-button cart-clear" disabled={!!pending || busy} onClick={() => setCart({})}><Trash2 size={16}/>すべて取消</button>}</div>{!count && <div className="cart-empty"><ShoppingBag size={40} strokeWidth={1.3}/><strong>何にしましょうか？</strong><p>商品をタッチすると<br/>ここに追加されます。</p></div>}<div className="cart-lines">{entries.map(([id, qty]) => { const product = entryProduct(id); return <div className="cart-line" key={id}><div><h3>{product?.name || "商品を確認中"}</h3><strong>{yen(withTax((product?.price || 0) * qty, product))}</strong></div><div className="stepper"><button aria-label={`${product?.name}を1点減らす`} onClick={() => change(id, -1)} disabled={!!pending || busy}><Minus size={16}/></button><span key={qty} className="kiosk-quantity">{qty}</span><button aria-label={`${product?.name}を1点増やす`} onClick={() => change(id, 1)} disabled={!!pending || busy || qty >= limit(id)}><Plus size={16}/></button></div></div>; })}</div><div className="cart-total"><span>合計<small>（税込）</small></span><strong>{yen(total)}</strong></div>{invalid && <p className="alert">販売終了の商品をカートから外してください。</p>}{error && <p className="alert" role="alert">{error}</p>}<button className="wide" onClick={() => { if (pending) void submit(); else setConfirming(true); }} disabled={!restored || !online || busy || !count || (!pending && (!live.fresh || invalid))}>{busy ? "注文を確認しています…" : pending ? "注文結果を確認" : "注文内容を確認する"}<ArrowRight size={20}/></button><p className="kiosk-cart-hint">次の画面で内容を確認できます</p></aside></div><ConfirmDialog open={idle.left !== null} title="ご注文を続けますか？" confirmLabel="注文を続ける" hideCancel compact onCancel={idle.keep} onConfirm={idle.keep}><p className="idle-countdown"><strong>{idle.left}</strong>秒</p><p>しばらく操作がないため、まもなく選んだ商品を取り消して最初の画面に戻ります。続ける場合はボタンを押してください。</p></ConfirmDialog></>;
}

/** 注文完了のマーク。円を描いてからチェックを描き、まわりに粒が広がる（動きを減らす設定のときは静止表示）。 */
function DoneMark() {
  return <span className="done-mark" aria-hidden="true">
    {Array.from({ length: 12 }, (_, i) => <i key={i} className="done-spark" style={{ ["--angle" as string]: `${i * 30}deg`, ["--delay" as string]: `${0.55 + (i % 3) * 0.05}s` }}/>)}
    <svg viewBox="0 0 96 96" width="96" height="96"><circle className="done-ring" cx="48" cy="48" r="42"/><path className="done-check" d="M28 50 l13 13 l27 -29"/></svg>
  </span>;
}

function OrderSteps({ step }: { step: number }) {
  return <ol className="kiosk-steps" aria-label="ご注文の流れ">{["商品を選ぶ", "内容を確認", "番号でお受け取り"].map((label, index) => <li key={label} aria-current={step === index + 1 ? "step" : undefined}><span>{index + 1}</span>{label}</li>)}</ol>;
}
