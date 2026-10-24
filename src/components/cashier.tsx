"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Banknote, Check, CreditCard, History, PackageCheck, PencilLine, Printer, ReceiptText, Search, Smartphone, Tag, Ticket } from "lucide-react";
import { useOrderRelay } from "@/hooks/use-payment-relay";
import { usePublishCustomerDisplay } from "@/hooks/use-customer-display";
import { RELAY_WAIT_MS, squarePlatform } from "@/lib/square/protocol";
import { playSound, useSoundUnlock } from "@/lib/sound";
import { useCashierOrders, useOnline } from "@/hooks/use-live";
import { useRegisterState } from "@/hooks/use-register";
import { usePermissions } from "@/hooks/use-permissions";
import { useDeviceSettings, usePrinterStatus, type PrinterStatus } from "@/hooks/use-printer";
import { useQrScanner } from "@/hooks/use-qr";
import { callNumberFromQr, orderIdFromQr } from "@/lib/devices/domain";
import { couponCodeFromQr } from "@/lib/coupons/domain";
import { GiftCouponButton } from "./gift-coupon";
import { CouponCameraQrButton } from "./camera-qr";
import { staffBadgeFromQr } from "@/lib/staff/domain";
import { PRINTER_STALE_MS } from "@/lib/printer/epson";
import { CashierNav } from "./section-nav";
import { Keypad, NumericInput, useKeypadEnabled } from "./keypad";
import { Pager } from "./pager";
import { usePaging } from "@/hooks/use-paging";
import { post } from "./session";
import { ConfirmDialog, Dialog, Elapsed, Empty, LiveStatus, clockTime, yen } from "./ui";
import { businessDate } from "@/lib/orders/domain";
import { ReceiptPanel } from "./receipt";
import { CashierNotices } from "./cashier-notices";
import { SaleReceiptButton } from "./sale-receipt";
import { SquareManualComplete } from "./square-manual";
import { OrderEditDialog } from "./order-edit";
import { discountAmount, subtotalOf } from "@/lib/orders/tax";
import type { Order } from "@/types/order";
import { InfoButton } from "./manual-dialog";

const ORDER_ROW_HEIGHT = 108;
/** 検索欄の番号に続きの番号があるとき、入力が止まってから注文を開くまでの時間。 */
const SEARCH_OPEN_DELAY_MS = 1500;
/**
 * 一覧の絞り込み。お客様は呼ばれてから来ることが多いので、調理完了の注文だけに絞れるようにする。
 * 受け渡し・キャンセルの済んだ注文はもう使わないので、ふだんの一覧には出さず「アーカイブ」にまとめる（領収書の再発行などで開く）。
 */
const LIST_FILTERS = [
  { key: "all", label: "受け渡し前", test: (o: Order) => o.fulfillmentStatus === "pending" },
  { key: "ready", label: "受取待ち", test: (o: Order) => o.kitchenStatus === "ready" && o.fulfillmentStatus === "pending" },
  { key: "unpaid", label: "未会計", test: (o: Order) => o.paymentStatus === "unpaid" && o.fulfillmentStatus === "pending" },
  { key: "archive", label: "アーカイブ", test: (o: Order) => o.fulfillmentStatus !== "pending" },
] as const;
export function Cashier() {
  // QR・クーポンの読み取り音。最初の操作（画面に触れる・QR リーダーの入力）で鳴らせるようにする。
  useSoundUnlock();
  const register = useRegisterState(); const registerOpen = !!register.data?.sessionId;
  const live = useCashierOrders(register.data?.sessionId ?? null); const online = useOnline();
  const { staff, can } = usePermissions();
  // 機器設定でプリンタをオフにしているときは、プリンタがないものとして扱う（警告も出さない）。
  const devices = useDeviceSettings();
  const allPrinters = usePrinterStatus(); const printers = devices.printer ? allPrinters : [];
  const [giftOpen, setGiftOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null); const [search, setSearch] = useState("");
  const [message, setMessage] = useState(""); const [scanError, setScanError] = useState(""); const [historyOpen, setHistoryOpen] = useState(false);
  // 一覧は今の営業（レジ開け〜精算）の注文だけにする。精算すると空になり、前の営業の注文は翌日に持ち越さない。
  // 受け渡し前の注文は精算できないので通常は残らないが、この決まりより前の注文が残っていれば片付けられるよう出す。
  const sessionId = register.data?.sessionId ?? null;
  const current = live.data.filter(o => o.fulfillmentStatus === "pending" || (!!sessionId && o.sessionId === sessionId));
  // 番号札の QR（…/wait/A-09-KRC<注文ID>）か呼出番号だけの QR（A-01・01）を読み取ったら、その注文を選ぶ。カーソルの位置は関係ない。
  // 番号札の QR は呼出番号と注文IDの両方を持つので、注文IDで選ぶ（前の営業・別の環境の番号札で、同じ番号の別の注文を選ばないため）。
  // 呼出番号だけの QR は番号で選ぶ（営業ごとに振り直すので重ならない。受け渡し前の注文を優先）。検索欄は空に戻す。
  useQrScanner(text => {
    // 担当者カード（QR）は担当者欄（StaffBar）で切り替える。
    if (staffBadgeFromQr(text)) return;
    // クーポンは「番号札の QR → クーポンの QR」の順に読む。選んでいる注文に使う（サーバーで使い捨てを確かめる）。
    const coupon = couponCodeFromQr(text);
    if (coupon) {
      const target = current.find(o => o.id === selected);
      setMessage("");
      if (!target) {
        if (!staff) { setScanError("担当者を設定してください。"); return; }
        void post<{ orderId: string; callNumber: string; printProblem?: string }>("/api/coupons/redeem-gift", { code: coupon, staffToken: staff.token }).then(result => { playSound("coupon"); setSelected(result.orderId); setScanError(""); setMessage(`${result.callNumber}：無料商品券で0円会計しました。${result.printProblem || ""}`); }).catch(e => { playSound("error"); setScanError(e.message); });
        return;
      }
      if (!staff) { playSound("error"); setScanError("担当者を設定してから、クーポンを読み込んでください。"); return; }
      void post<{ label: string; totalAmount: number; excluded?: string[] }>(`/api/orders/${target.id}/coupon`, { code: coupon, staffToken: staff.token })
        .then(result => { playSound("coupon"); setScanError(""); setMessage(`${target.callNumber} にクーポン（${result.label}）を使いました${result.excluded?.length ? `（${result.excluded.join("・")}はクーポン対象外）` : ""}。お会計は ${yen(result.totalAmount)} です。`); })
        .catch(e => { playSound("error"); setScanError((e as Error).message); });
      return;
    }
    const id = orderIdFromQr(text), number = callNumberFromQr(text);
    const label = number === null ? "" : `A-${String(number).padStart(2, "0")}`;
    const found = id ? current.find(o => o.id === id)
      : number !== null ? [...current].sort((a, b) => Number(b.fulfillmentStatus === "pending") - Number(a.fulfillmentStatus === "pending")).find(o => Number(o.callNumber.replace(/\D/g, "")) === number) : undefined;
    setSearch(""); setMessage("");
    if (!found) playSound("error");
    if (found) { setSelected(found.id); setScanError(""); }
    else setScanError(id ? `読み取った番号札${label ? `（${label}）` : ""}の注文が見つかりません。受け渡し済みか、前の営業の番号札です。`
      : number !== null ? `読み取った呼出番号（${label}）の注文が見つかりません。受け渡し済みか、前の営業の番号です。`
      : `番号札・呼出番号の QR ではありません（${text.trim().slice(0, 30)}）。`);
  }, devices.qrReader && !giftOpen, true);
  useEffect(() => { setSelected(new URLSearchParams(window.location.search).get("order")); }, []);
  const dismissScan = useCallback(() => setScanError(""), []);
  const dismissMessage = useCallback(() => setMessage(""), []);
  const openOrder = useCallback((orderId: string) => { setSelected(orderId); setSearch(""); setScanError(""); }, []);
  // 呼出番号は営業ごとに振り直すので重ならない。検索欄の番号が1つの注文に決まったら、そのまま開く（受け渡し前の注文を優先）。
  // 打っている途中で開かないよう、続きの番号がある（「1」のとき A-10〜A-19 もある）ときは、入力が止まってから開く。
  const numberOf = (o: Order) => Number(o.callNumber.replace(/\D/g, ""));
  const typed = search ? Number(search) : null;
  const exact = typed === null ? undefined : [...current].sort((a, b) => Number(b.fulfillmentStatus === "pending") - Number(a.fulfillmentStatus === "pending")).find(o => numberOf(o) === typed);
  const extendable = typed !== null && current.some(o => numberOf(o) !== typed && String(numberOf(o)).startsWith(String(typed)));
  useEffect(() => {
    if (!exact) return;
    const open = () => { setSelected(exact.id); setSearch(""); setMessage(""); setScanError(""); };
    if (!extendable) { open(); return; }
    const timer = setTimeout(open, SEARCH_OPEN_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search, exact?.id, extendable]);
  const ready = live.data.filter(o => o.kitchenStatus === "ready" && o.fulfillmentStatus === "pending");
  // 検索は呼出番号の数字部分で行う（テンキーで入れられるように）。「12」で A-12 などが見つかる。
  const [filter, setFilter] = useState<(typeof LIST_FILTERS)[number]["key"]>("all");
  const matched = current.filter(o => o.callNumber.replace(/\D/g, "").includes(search));
  const orders = matched.filter(LIST_FILTERS.find(f => f.key === filter)!.test);
  const order = current.find(o => o.id === selected);
  // 一覧はスクロールさせず、ページ送りで切り替える。行の高さは CSS の .order-row と揃える。
  const paging = usePaging(orders, { itemHeight: ORDER_ROW_HEIGHT }, `${search} ${filter}`);
  // テンキーはほかの画面と同じく右の列に常に置く（明細の中に置くと、注文を選んだときに消えてしまう）。
  const keypad = useKeypadEnabled();
  return <><CashierNav badgeScan={devices.qrReader}/><GiftCouponButton open={giftOpen} onOpenChange={setGiftOpen} qrReader={devices.qrReader} token={staff?.token ?? null} disabled={!online || !sessionId} onDone={(id, text) => { setSelected(id); setMessage(text); setScanError(""); }}/><LiveStatus {...live}/><CashierNotices registerClosed={!register.loading && !registerOpen} registerError={register.error} scanError={scanError} message={message} printers={printers} onDismissScan={dismissScan} onDismissMessage={dismissMessage} onOpenOrder={openOrder}/><div className={`cashier-layout ${order ? "has-selection" : ""} ${keypad ? "with-keypad" : ""}`}><section className="order-list-panel"><label className="search"><Search size={20}/><NumericInput label="呼出番号で検索" kind="code" maxLength={4} value={search} onChange={setSearch} autoFocus placeholder="呼出番号の数字で検索（例: 12）"/></label><div className="list-filter cashier-filter" role="radiogroup" aria-label="一覧の絞り込み">{LIST_FILTERS.map(f => <button type="button" key={f.key} role="radio" aria-checked={filter === f.key} className={filter === f.key ? "" : "secondary"} onClick={() => setFilter(f.key)}>{f.label}<b>{matched.filter(f.test).length}</b></button>)}</div><div className="order-list paged" ref={paging.ref}>{paging.visible.map(o => <button key={o.id} aria-pressed={o.id === selected} className={`order-row ${o.id === selected ? "selected" : ""}`} onClick={() => { setSelected(o.id); setMessage(""); setScanError(""); }}><div><strong className="fuda">{o.callNumber}</strong><small>{o.readyAt ? "調理完了" : "受付"} <Elapsed since={o.readyAt || o.createdAt}/></small></div><div><span className={`status ${o.paymentStatus}`}>{o.paymentStatus === "paid" ? "会計済み" : o.paymentStatus === "processing" ? "決済確認待ち" : o.paymentStatus === "refunded" ? "取消済み" : "未会計"}</span><small>{o.fulfillmentStatus === "cancelled" ? "キャンセル済み" : o.fulfillmentStatus === "completed" ? "受け渡し済み" : o.kitchenStatus === "ready" ? "調理完了" : "調理待ち"}</small><b>{yen(o.totalAmount)}</b></div></button>)}</div>{!live.loading && !live.error && !orders.length && <Empty title={search ? "該当する番号はありません" : filter === "archive" ? "受け渡しの済んだ注文はありません" : filter !== "all" ? "該当する注文はありません" : "注文はありません"}>{search ? "番号を確認して再検索してください。受け渡しの済んだ注文は「アーカイブ」で探せます。" : filter === "archive" ? "受け渡し・キャンセルの済んだ注文がここに移ります。" : filter !== "all" ? "「受け渡し前」に切り替えると、ほかの注文を確認できます。" : registerOpen ? "注文を受け付けると、ここに表示されます。" : "精算済みの営業の注文は表示しません。「前の営業の注文を探す」から開けます。"}</Empty>}{orders.length > 0 && <Pager page={paging.page} pageCount={paging.pageCount} onPrev={paging.prev} onNext={paging.next}/>}<button type="button" className="text-button past-orders-open list-only" onClick={() => setHistoryOpen(true)}><History size={18}/>前の営業の注文を探す</button></section><section className="order-detail-panel">{order ? <PaymentPanel key={order.id} order={order} enabled={online && live.fresh} registerOpen={registerOpen} staffToken={staff?.token ?? null} canRefund={can("orderRefund")} canReprint={printers.length > 0} onBack={() => setSelected(null)} onComplete={() => { setSelected(null); setMessage(`${order.callNumber} のお渡しが完了しました。`); }} onEdited={setMessage}/> : <div className="detail-empty"><Empty title="注文を選択してください">お会計する呼出番号を一覧から選ぶか、テンキーで番号を検索します。</Empty><button type="button" className="text-button past-orders-open" onClick={() => setHistoryOpen(true)}><History size={18}/>前の営業の注文を探す（領収書の再発行など）</button></div>}</section>{keypad && <aside className="cashier-keypad"><Keypad><CashierInfo orders={current} printers={printers}/></Keypad></aside>}</div><PastOrders open={historyOpen} onClose={() => setHistoryOpen(false)} staffToken={staff?.token ?? null} printer={printers.length > 0}/></>;
}
function PaymentPanel({ order, enabled, registerOpen, staffToken, canRefund, canReprint, onBack, onComplete, onEdited }: { order: Order; enabled: boolean; registerOpen: boolean; staffToken: string | null; canRefund: boolean; canReprint: boolean; onBack: () => void; onComplete: () => void; onEdited: (message: string) => void }) {
  const [busy, setBusy] = useState(false); const guard = useRef(false);
  const [error, setError] = useState(""); const [cash, setCash] = useState("");
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [refundConfirm, setRefundConfirm] = useState(false); const [refundReason, setRefundReason] = useState("");
  const [reprinted, setReprinted] = useState(false);
  // QR が読めないときに、券に印字されたコードを入力してクーポンを使う。
  const [couponOpen, setCouponOpen] = useState(false); const [couponText, setCouponText] = useState("");
  const couponInput = couponCodeFromQr(couponText);
  const [discountOpen, setDiscountOpen] = useState(false); const [receiptOpen, setReceiptOpen] = useState(false);
  const [discountType, setDiscountType] = useState<"amount" | "percent">("amount");
  const [discountValue, setDiscountValue] = useState(""); const [discountReason, setDiscountReason] = useState("");
  const [cashConfirm, setCashConfirm] = useState(false); const [noCharge, setNoCharge] = useState(false);
  const [handoffConfirm, setHandoffConfirm] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [transactionId, setTransactionId] = useState(""); const [launchUrl, setLaunchUrl] = useState("");
  // お金を扱う操作は、選択中の担当者を付けて送る。
  const withStaff = (data: object = {}) => ({ ...data, staffToken });
  async function action(name: string, data = {}) {
    if (guard.current) return false;
    guard.current = true; setBusy(true); setError("");
    try {
      const result = await post<{ url?: string }>(`/api/orders/${order.id}/${name}`, data);
      if (result.url) {
        setLaunchUrl(result.url);
        // 準備ができたら、そのまま Square POS アプリに切り替える（押し直しを省く）。
        // ブラウザに止められたときのために、下の「Square POSアプリを開く」も残す。
        if (name === "square-start") window.location.href = result.url;
      }
      if (["cash-payment", "square-manual", "complete"].includes(name)) playSound("complete");
      if (name === "complete") onComplete();
      if (name === "coupon") playSound("coupon");
      if (name === "square-reconcile") { setLaunchUrl(""); setNoCharge(false); }
      return true;
    } catch (e) { playSound("error"); setError((e as Error).message); return false; }
    finally { guard.current = false; setBusy(false); }
  }
  const canPay = enabled && registerOpen && !!staffToken;
  // PC など Square POS アプリを開けない端末では、スマホの「決済待機」画面へ決済を送る。
  const [remoteSquare, setRemoteSquare] = useState(false);
  useEffect(() => setRemoteSquare(!squarePlatform()), []);
  // 送った依頼は注文ごとに探す（別の注文に切り替えて戻ってきても、待機中なら表示して取り消せる）。5分を過ぎた依頼はスマホでも始められないので出さない。
  const orderRelay = useOrderRelay(order.id);
  const waitingRelay = orderRelay && Date.now() - orderRelay.createdAt <= RELAY_WAIT_MS ? orderRelay : null;
  async function sendToPhone() {
    if (guard.current) return;
    guard.current = true; setBusy(true); setError("");
    try { await post<{ relayId: string }>("/api/payment-relays", { orderId: order.id, staffToken }); }
    catch (e) { setError((e as Error).message); }
    finally { guard.current = false; setBusy(false); }
  }
  async function cancelRelay() {
    if (!waitingRelay) return;
    setBusy(true); setError("");
    try { await post(`/api/payment-relays/${waitingRelay.id}/cancel`, {}); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  const active = order.fulfillmentStatus === "pending";
  // 確認中に別端末が受け渡し・調理取り消しをしたら、確認そのものを捨てる。
  const canHandOff = active && order.paymentStatus === "paid" && order.kitchenStatus === "ready";
  useEffect(() => { if (handoffConfirm && !canHandOff) setHandoffConfirm(false); }, [handoffConfirm, canHandOff]);
  // 会計が済んだら（現金・Square から戻ったとき）、受け渡しを忘れないよう、そのまま受け渡しの確認を出す。調理中ならボタンの説明だけにする。
  const [suggested, setSuggested] = useState(false);
  const previousPayment = useRef(order.paymentStatus);
  useEffect(() => {
    const before = previousPayment.current;
    previousPayment.current = order.paymentStatus;
    if (before !== "paid" && order.paymentStatus === "paid" && canHandOff) { setSuggested(true); setHandoffConfirm(true); }
  }, [order.paymentStatus, canHandOff]);
  const received = Number(cash); const cashValid = cash === "" || (Number.isSafeInteger(received) && received >= order.totalAmount);
  usePublishCustomerDisplay(order, cashConfirm ? cash : null);
  return <><button className="text-button back" onClick={onBack}><ArrowLeft size={18}/> 一覧に戻る</button><div className="detail-heading"><div><p className="eyebrow">呼出番号</p><h2 className="fuda">{order.callNumber}</h2><InfoButton manual="cashier" section="会計"/><small>受付 {clockTime(order.createdAt)}</small></div><div className="detail-heading-side"><span className="pill green-pill"><Check size={15}/> {order.kitchenStatus === "ready" ? "調理完了" : "調理待ち"}</span>{canReprint && order.fulfillmentStatus === "pending" && <button type="button" className="secondary reprint-button" disabled={!enabled || !staffToken || busy} onClick={async () => { if (await action("reprint", withStaff())) setReprinted(true); }}><Printer size={18}/>{reprinted ? "印刷を予約しました" : "番号札を再印刷"}</button>}</div></div><div className="receipt-columns"><span>商品名 / 数量</span><span>金額</span></div><div className="detail-items">{order.items.map(i => <div key={i.rewardCouponCode ?? `${i.productId}:${i.optionId ?? ""}`}><span>{i.name}<small>× {i.quantity}</small>{i.discountExcluded && <small className="coupon-excluded">クーポン対象外</small>}</span><b>{yen(i.price * i.quantity)}</b></div>)}</div><div className="payment-total"><span>お会計金額<small>（税込）</small>{order.taxMode === "exclusive" && <small className="discount-line">税抜 {yen((order.subtotal ?? subtotalOf(order.items)) - (order.discountAmount ?? 0))} ＋ 消費税 {yen(order.totalAmount - (order.subtotal ?? subtotalOf(order.items)) + (order.discountAmount ?? 0))}</small>}{(order.discountAmount ?? 0) > 0 && <small className="discount-line">小計 {yen(order.subtotal ?? subtotalOf(order.items))} − 割引 {yen(order.discountAmount!)}{order.discountReason && `（${order.discountReason}）`}</small>}</span><strong>{yen(order.totalAmount)}</strong></div>{error && <p className="alert" role="alert">{error}</p>}
    {active && order.paymentStatus === "unpaid" && !waitingRelay && <div className="payment-actions"><button className="cash-button" disabled={!canPay || busy} onClick={() => { setCash(""); setCashConfirm(true); }}><Banknote/> 現金でお会計</button>
    <button className="square-button" disabled={!canPay || busy || !!waitingRelay || order.totalAmount === 0} onClick={() => {
      // この端末で Square POS アプリを開けないとき（PC など）は、スマホの「決済待機」画面へ送る。
      const platform = squarePlatform();
      if (!platform) { void sendToPhone(); return; }
      void action("square-start", withStaff({ platform }));
    }}><CreditCard/>{busy ? "準備しています…" : remoteSquare ? "Squareで決済（スマホへ送る）" : "Squareで決済"}</button></div>}
    {/* スマホへ送っている間は、会計のボタンの代わりに出す（現金に切り替えるときは取り消してから）。 */}
    {active && waitingRelay && order.paymentStatus === "unpaid" && <div className="relay-status" role="status"><Smartphone size={22}/><div><b>スマホの決済待機画面に送りました</b><span>スマホで「Squareで決済」を押してください。決済が終わると、ここも会計済みになります。</span></div><button type="button" className="secondary" disabled={busy} onClick={() => void cancelRelay()}>取り消す</button></div>}
    {active && order.paymentStatus === "processing" && <div className="reconcile"><span className="status processing">Squareの決済結果を確認中</span>{launchUrl && <a className="button square-button wide" href={launchUrl} onClick={() => setLaunchUrl("")}>Square POSアプリが開かないときはこちら <CreditCard size={19}/></a>}<p>決済後は自動で戻ります。Squareで決済をやめたときは、下の「決済しなかった場合」から未会計に戻します。</p><label>Square取引ID（戻り結果がない場合）<input value={transactionId} onChange={e => setTransactionId(e.target.value)} autoComplete="off" placeholder="取引IDを入力"/></label><button className="secondary wide" disabled={!enabled || busy} onClick={() => action("square-reconcile", transactionId.trim() ? { transactionId: transactionId.trim() } : {})}>{busy ? "確認中…" : "決済結果を再確認"}</button><details><summary>決済しなかった場合</summary><p>Squareアプリで決済を終了し、取引履歴に売上がなく、オフラインの未送信決済もないことを確認してください。</p><label className="checkbox"><input type="checkbox" checked={noCharge} onChange={e => setNoCharge(e.target.checked)}/>請求されていないことを確認しました</label><button className="secondary wide" disabled={!enabled || busy || !noCharge || !!transactionId.trim() || !staffToken} onClick={() => action("square-reconcile", withStaff({ confirmNoCharge: true }))}>未会計に戻す</button></details>
      <SquareManualComplete amount={order.totalAmount} disabled={!enabled || busy || !staffToken} onComplete={note => action("square-manual", withStaff({ note }))}/></div>}
    {active && order.paymentStatus === "paid" && <div className="handoff"><div className="paper-buttons"><SaleReceiptButton order={order} staffToken={staffToken} printer={canReprint}/><button type="button" className="secondary receipt-button" onClick={() => setReceiptOpen(true)}><ReceiptText size={18}/>領収書{(order.receiptCount ?? 0) > 0 && `（発行済み ${order.receiptCount}回）`}</button></div><div className="paid-banner"><Check size={22}/><span>{order.totalAmount === 0 ? "0円" : order.paymentMethod === "cash" ? "現金" : "Square"}でお会計済み{order.paidStaffName && `（担当：${order.paidStaffName}）`}</span></div><p>{order.kitchenStatus === "ready" ? "商品をお渡ししてから、下のボタンを押してください。" : "会計済みです。調理完了後に受け渡しできます。"}</p><button className="wide" disabled={!enabled || busy || order.kitchenStatus !== "ready"} onClick={() => setHandoffConfirm(true)}><PackageCheck/>{busy ? "更新中…" : "商品を手渡し・注文完了"}</button></div>}
    <ConfirmDialog open={handoffConfirm && canHandOff} title={suggested ? "お会計が済みました。商品をお渡ししますか？" : "商品をすべてお渡ししましたか？"} confirmLabel="手渡し・注文完了" cancelLabel={suggested ? "あとで渡す" : undefined} busy={busy}
      onCancel={() => { setHandoffConfirm(false); setSuggested(false); }}
      onConfirm={() => { setHandoffConfirm(false); setSuggested(false); void action("complete"); }}>
      {suggested && <p>商品をお渡ししたら「手渡し・注文完了」を押してください。まだのときは「あとで渡す」を押し、お渡ししてから下のボタンで完了にします。</p>}
      <p><strong className="modal-number">{order.callNumber}</strong> ／ {order.items.reduce((sum, i) => sum + i.quantity, 0)} 点</p>
      <p>確定すると呼出表示と受付一覧から消えます。お渡し前に押さないでください。</p>
    </ConfirmDialog>
    <ConfirmDialog open={cashConfirm && active && order.paymentStatus === "unpaid"} title="現金でお会計" confirmLabel="現金を受領・会計完了" busy={busy} confirmDisabled={!canPay || !cashValid}
      onCancel={() => setCashConfirm(false)}
      onConfirm={async () => { if (await action("cash-payment", withStaff(cash !== "" && cashValid ? { received } : {}))) setCashConfirm(false); }}>
      <p><strong className="modal-number">{order.callNumber}</strong> ／ お会計 <strong>{yen(order.totalAmount)}</strong></p>
      <dl className="info-list">
          <div className="strong"><dt>お会計金額</dt><dd>{yen(order.totalAmount)}</dd></div>
          <div><dt>お預かり</dt><dd>{cash ? yen(received) : "—"}</dd></div>
          <div className={cash && !cashValid ? "strong warn" : "strong"}><dt>お釣り</dt><dd>{!cash ? "—" : cashValid ? yen(received - order.totalAmount) : "不足"}</dd></div>
        </dl>
      <label className="modal-field">お預かり金額（任意）<NumericInput label="お預かり金額" value={cash} onChange={setCash} maxLength={7} placeholder={String(order.totalAmount)} autoFocus/></label>
      <Keypad quick={[{ label: "ちょうど", value: String(order.totalAmount) }, ...[1000, 5000, 10000].filter(v => v > order.totalAmount).map(v => ({ label: yen(v), value: String(v) }))]}/>
      {cash && <p className="modal-change">お釣り <strong>{cashValid ? yen(received - order.totalAmount) : "お預かり額が不足しています"}</strong></p>}
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
    <ConfirmDialog open={cancelConfirm && active && order.paymentStatus === "unpaid"} title="注文をキャンセルしますか？" confirmLabel="キャンセルを確定" cancelLabel="戻る" busy={busy} confirmDisabled={!enabled || !staffToken || !cancelReason.trim()}
      onCancel={() => setCancelConfirm(false)}
      onConfirm={async () => { if (await action("cancel", withStaff({ reason: cancelReason.trim() }))) setCancelConfirm(false); }}>
      <p><strong className="modal-number">{order.callNumber}</strong> ／ {yen(order.totalAmount)}</p>
      <p>キャンセルすると厨房・呼出表示から消えます。厨房にも伝えてください。</p>
      <label className="modal-field">キャンセル理由<input value={cancelReason} maxLength={200} onChange={event => setCancelReason(event.target.value)} autoFocus/></label>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
    <ConfirmDialog open={refundConfirm && order.paymentStatus === "paid"} title="会計を取り消しますか？" confirmLabel="返金して取り消す" cancelLabel="戻る" busy={busy} confirmDisabled={!canPay || !canRefund || !refundReason.trim()}
      onCancel={() => setRefundConfirm(false)}
      onConfirm={async () => { if (await action("refund", withStaff({ reason: refundReason.trim() }))) setRefundConfirm(false); }}>
      <p><strong className="modal-number">{order.callNumber}</strong> ／ 返金額 <strong>{yen(order.totalAmount)}</strong></p>
      <p>ドロアから返金して、注文を取り消します。取り消した会計は売上から外れます。</p>
      <label className="modal-field">取消理由<input value={refundReason} maxLength={200} onChange={event => setRefundReason(event.target.value)} placeholder="例：注文間違い・返品" autoFocus/></label>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
    <ConfirmDialog open={discountOpen && active && order.paymentStatus === "unpaid"} title="割引" confirmLabel={Number(discountValue || 0) > 0 ? "割引を設定" : "割引を外す"} cancelLabel="戻る" busy={busy}
      confirmDisabled={!enabled || !staffToken || (Number(discountValue || 0) > 0 && !discountReason.trim()) || (discountType === "percent" && Number(discountValue || 0) > 100) || discountAmount(order.subtotal ?? subtotalOf(order.items), { type: discountType, value: Number(discountValue || 0) }) >= (order.subtotal ?? subtotalOf(order.items))}
      onCancel={() => setDiscountOpen(false)}
      onConfirm={async () => { if (await action("discount", withStaff({ type: discountType, value: Number(discountValue || 0), reason: discountReason.trim() }))) setDiscountOpen(false); }}>
      <p><strong className="modal-number">{order.callNumber}</strong> ／ 小計 {yen(order.subtotal ?? subtotalOf(order.items))}</p>
      <div className="segmented" role="radiogroup" aria-label="割引の種類">{(["amount", "percent"] as const).map(t => <button type="button" key={t} role="radio" aria-checked={discountType === t} className={discountType === t ? "" : "secondary"} onClick={() => { setDiscountType(t); setDiscountValue(""); }}>{t === "amount" ? "金額（円）" : "率（%）"}</button>)}</div>
      <label className="modal-field">{discountType === "amount" ? "割引額（円）" : "割引率（%）"}<NumericInput label={discountType === "amount" ? "割引額" : "割引率"} value={discountValue} onChange={setDiscountValue} maxLength={discountType === "amount" ? 6 : 3} placeholder="0" autoFocus/></label>
      <label className="modal-field">理由<input value={discountReason} maxLength={200} onChange={e => setDiscountReason(e.target.value)} placeholder="例：クーポン・スタッフ割引"/></label>
      <p className="modal-change">割引後 <strong>{yen(order.subtotal ?? subtotalOf(order.items) - discountAmount(order.subtotal ?? subtotalOf(order.items), { type: discountType, value: Number(discountValue || 0) }))}</strong></p>
      <Keypad quick={discountType === "amount" ? [50, 100, 200, 500].map(v => ({ label: yen(v), value: String(v) })) : [5, 10, 20, 50].map(v => ({ label: `${v}%`, value: String(v) }))}/>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
    <ConfirmDialog open={couponOpen && active && order.paymentStatus === "unpaid"} title="クーポンのコードを入力" confirmLabel="クーポンを使う" cancelLabel="戻る" busy={busy} compact confirmDisabled={!couponInput || !enabled || !staffToken}
      onCancel={() => setCouponOpen(false)}
      onConfirm={async () => { if (couponInput && await action("coupon", withStaff({ code: couponInput }))) setCouponOpen(false); }}>
      <p>QR が読めないときは、券に印字されたコード（CPN-XXXX-XXXX-XXXX）を入力します。番号札の QR のあとにクーポンの QR を読めば、入力はいりません。</p>
      <label className="modal-field">コード<input value={couponText} maxLength={20} autoCapitalize="characters" autoComplete="off" placeholder="CPN-XXXX-XXXX-XXXX" onChange={event => setCouponText(event.target.value)} autoFocus/></label>
      <CouponCameraQrButton onRead={setCouponText} disabled={busy}/>
      {couponText && !couponInput && <p className="button-reason">コードは CPN- と英数字12文字です。</p>}
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
    {editOpen && <OrderEditDialog order={order} open={active && order.paymentStatus === "unpaid"} staffToken={staffToken} enabled={enabled} onClose={() => setEditOpen(false)} onSaved={message => { setEditOpen(false); onEdited(message); }}/>}
    <Dialog open={receiptOpen && order.paymentStatus === "paid"} title="領収書" wide onClose={() => setReceiptOpen(false)}>
      <ReceiptPanel order={order} staffToken={staffToken} printer={canReprint} onClose={() => setReceiptOpen(false)}/>
    </Dialog>
    {!active && <p className="paid-banner">{order.fulfillmentStatus === "cancelled" ? `キャンセル済み：${order.cancelReason || ""}` : "受け渡し済み・注文完了"}</p>}
    {/* 受け渡しのあとでも、会計済みの注文は領収書を発行・再発行できる。 */}
    {!active && order.paymentStatus === "paid" && <div className="paper-buttons"><SaleReceiptButton order={order} staffToken={staffToken} printer={canReprint}/><button type="button" className="secondary receipt-button" onClick={() => setReceiptOpen(true)}><ReceiptText size={18}/>領収書{(order.receiptCount ?? 0) > 0 && `（発行済み ${order.receiptCount}回）`}</button></div>}
    {active && order.paymentStatus === "unpaid" && <div className="cancel-order"><button className="secondary" disabled={!enabled || !staffToken || busy} onClick={() => { setDiscountType("amount"); setDiscountValue(order.discountAmount ? String(order.discountAmount) : ""); setDiscountReason(order.discountReason ?? ""); setDiscountOpen(true); }}><Tag size={18}/>{(order.discountAmount ?? 0) > 0 ? "割引を変更" : "割引"}</button><button className="secondary" disabled={!enabled || !staffToken || busy || !!waitingRelay} onClick={() => setEditOpen(true)}><PencilLine size={18}/>注文を編集</button>{!(order.discountAmount ?? 0) && <button className="secondary" disabled={!enabled || !staffToken || busy} onClick={() => { setCouponText(""); setCouponOpen(true); }}><Ticket size={18}/>クーポン</button>}<button className="secondary" disabled={!enabled || !staffToken || busy} onClick={() => { setCancelReason(""); setCancelConfirm(true); }}>キャンセル</button></div>}
    {active && order.paymentStatus === "processing" && <p className="fine-print">決済確認待ちはキャンセルできません。上の手順で支払結果を確認してください。</p>}
    {order.paymentStatus === "paid" && order.paymentMethod === "cash" && <div className="cancel-order"><button className="secondary" disabled={!canPay || !canRefund || busy} onClick={() => { setRefundReason(""); setRefundConfirm(true); }}>会計を取り消す（現金返金）</button>{!registerOpen ? <p className="fine-print">レジ開け後に取り消せます。</p> : !!staffToken && !canRefund &&<p className="fine-print">会計の取消は責任者だけができます。責任者に切り替えてください。</p>}</div>}
    {order.paymentStatus === "paid" && order.paymentMethod === "square" && <p className="fine-print">Square決済の取消・返金はSquare側で行ってください。この画面の売上には反映されません。</p>}
  </>;
}

/** テンキーの上に出す受付の状況。 */
function CashierInfo({ orders, printers }: { orders: Order[]; printers: PrinterStatus[] }) {
  const pending = orders.filter(o => o.fulfillmentStatus === "pending");
  const count = (test: (o: Order) => boolean) => pending.filter(test).length;
  return <>
    {printers.map(p => <PrinterLine key={p.id} printer={p}/>)}
    <h3>受付の状況</h3>
    <dl className="info-list">
      <div className="strong"><dt>受取待ち（調理完了）</dt><dd>{count(o => o.kitchenStatus === "ready")}件</dd></div>
      <div><dt>調理待ち</dt><dd>{count(o => o.kitchenStatus === "queued")}件</dd></div>
      <div><dt>未会計</dt><dd>{count(o => o.paymentStatus === "unpaid")}件</dd></div>
      <div className={count(o => o.paymentStatus === "processing") ? "warn" : ""}><dt>Square決済の確認待ち</dt><dd>{count(o => o.paymentStatus === "processing")}件</dd></div>
      <div><dt>会計済み・受け渡し前</dt><dd>{count(o => o.paymentStatus === "paid")}件</dd></div>
    </dl>
  </>;
}

/**
 * 前の営業の注文。精算すると受付・会計の一覧から消えるので、受付日で探して開く（領収書の再発行・内容の確認）。
 * 会計・取消などの操作はできない（その営業は締めてあるため）。
 */
function PastOrders({ open, onClose, staffToken, printer }: { open: boolean; onClose: () => void; staffToken: string | null; printer: boolean }) {
  const [date, setDate] = useState("");
  const [result, setResult] = useState<{ orders: Order[]; truncated: boolean } | null>(null);
  const [number, setNumber] = useState("");
  const [selected, setSelected] = useState<Order | null>(null);
  const [receipt, setReceipt] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  useEffect(() => { if (open) { setDate(businessDate(new Date(Date.now() - 86_400_000))); setResult(null); setSelected(null); setNumber(""); setError(""); } }, [open]);
  async function search() {
    setBusy(true); setError(""); setSelected(null);
    try { setResult(await post<{ orders: Order[]; truncated: boolean }>("/api/orders/history", { date })); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  const shown = (result?.orders ?? []).filter(o => !number || Number(o.callNumber.replace(/\D/g, "")) === Number(number));
  const status = (o: Order) => o.fulfillmentStatus === "cancelled" ? (o.paymentStatus === "refunded" ? "会計取消" : "キャンセル") : o.paymentStatus === "paid" ? (o.fulfillmentStatus === "completed" ? "受け渡し済み" : "会計済み") : "未会計";
  return <Dialog open={open} title="前の営業の注文" wide onClose={onClose}>
    <div className="past-orders">
      <form className="past-orders-search" onSubmit={e => { e.preventDefault(); void search(); }}>
        <label>受付日<input type="date" value={date} max={businessDate(new Date())} onChange={e => setDate(e.target.value)} required/></label>
        <label>呼出番号（任意）<input value={number} inputMode="numeric" placeholder="例：12" onChange={e => setNumber(e.target.value.replace(/\D/g, "").slice(0, 4))}/></label>
        <button type="submit" disabled={busy || !date}>{busy ? "探しています…" : "探す"}</button>
      </form>
      {error && <p className="alert" role="alert">{error}</p>}
      {result?.truncated && <p className="alert" role="status">500件までしか表示していません。呼出番号で絞り込んでください。</p>}
      {selected ? <div className="past-order-detail">
        <button type="button" className="text-button back" onClick={() => setSelected(null)}><ArrowLeft size={18}/> 一覧に戻る</button>
        <h3>{selected.callNumber}<small>{selected.businessDate} 受付 {clockTime(selected.createdAt)} ／ {status(selected)}</small></h3>
        <div className="detail-items">{selected.items.map(i => <div key={i.rewardCouponCode ?? `${i.productId}:${i.optionId ?? ""}`}><span>{i.name}<small>× {i.quantity}</small>{i.discountExcluded && <small className="coupon-excluded">クーポン対象外</small>}</span><b>{yen(i.price * i.quantity)}</b></div>)}</div>
        <div className="payment-total"><span>お会計金額<small>（税込）</small>{(selected.discountAmount ?? 0) > 0 && <small className="discount-line">割引 {yen(selected.discountAmount!)}{selected.discountReason && `（${selected.discountReason}）`}</small>}</span><strong>{yen(selected.totalAmount)}</strong></div>
        {selected.paymentStatus === "paid" && <div className="paper-buttons"><SaleReceiptButton order={selected} staffToken={staffToken} printer={printer}/><button type="button" className="secondary receipt-button" onClick={() => setReceipt(true)}><ReceiptText size={18}/>領収書{(selected.receiptCount ?? 0) > 0 && `（発行済み ${selected.receiptCount}回）`}</button></div>}
      </div> : result && <div className="past-order-list">{shown.length ? shown.map(o => <button type="button" key={o.id} className="past-order-row" onClick={() => setSelected(o)}>
        <strong>{o.callNumber}</strong><span>{clockTime(o.createdAt)}</span><span>{status(o)}</span><b>{yen(o.totalAmount)}</b>
      </button>) : <p className="empty">この日の注文は見つかりません。</p>}</div>}
    </div>
    <div className="modal-actions single"><button type="button" onClick={onClose}>閉じる</button></div>
    <Dialog open={receipt && !!selected} title="領収書" wide onClose={() => setReceipt(false)}>
      {selected && <ReceiptPanel order={selected} staffToken={staffToken} printer={printer} onClose={() => setReceipt(false)}/>}
    </Dialog>
  </Dialog>;
}

/** 番号札プリンタの状態。問い合わせが途絶えた・直近にエラーがあったときは目立たせる。 */
function PrinterLine({ printer }: { printer: PrinterStatus }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 10_000); return () => clearInterval(timer); }, []);
  const stale = now - printer.lastSeenAt > PRINTER_STALE_MS;
  const recentError = printer.lastError && printer.lastErrorAt && now - printer.lastErrorAt < 10 * 60_000;
  const ago = Math.max(0, Math.round((now - printer.lastSeenAt) / 1000));
  return <dl className="info-list printer-line">
    <div className={stale || recentError ? "warn" : ""}><dt>番号札プリンタ{printer.id !== "default" ? `（${printer.id}）` : ""}</dt><dd>{stale ? `未接続（${ago < 120 ? `${ago}秒` : `${Math.round(ago / 60)}分`}前）` : recentError ? `エラー：${printer.lastError}` : "接続中"}</dd></div>
    {(printer.waiting ?? 0) > 0 && <div><dt>印刷待ち</dt><dd>{printer.waiting}枚</dd></div>}
  </dl>;
}

