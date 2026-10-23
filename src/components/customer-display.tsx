"use client";
import { useReportCustomerAlert } from "@/hooks/use-customer-alert";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useCustomerDisplay, useCustomerDisplayId } from "@/hooks/use-customer-display";
import { useStoreSettings } from "@/hooks/use-store";
import { DEFAULT_DISPLAY_ID, DISPLAY_OFF, THANKS_MS, screenOf, type CustomerDisplayItem, type CustomerDisplayState } from "@/lib/customer-display/domain";
import { useWakeLock } from "./payment-terminal";
import { useNow, yen } from "./ui";
import styles from "./customer-display.module.css";
import { WelcomeScreen } from "./welcome-screen";
import { StaffExit } from "./staff-exit";
import { EnvironmentBadge } from "./environment-badge";

/**
 * お客様表示。お客様に向けて横向きに置いたスマホ・タブレットに、受付・会計で選んでいる注文の合計金額などを出す。
 * 受付・会計で注文を選ぶと明細と合計、現金を入れるとお預かりとお釣り、会計が済むと「ありがとうございました」。
 * 何も選んでいないときは「いらっしゃいませ」。操作はしないので、スクロールさせず1画面に収める。
 */
export function CustomerDisplay() {
  const id = useCustomerDisplayId();
  // この画面は受け取るだけなので、受付・会計で使う「送らない（off）」は main として扱う。
  const displayId = id === DISPLAY_OFF ? DEFAULT_DISPLAY_ID : id;
  const live = useCustomerDisplay(displayId);
  useReportCustomerAlert("customerDisplay", live.error);
  const store = useStoreSettings();
  const now = useNow(1_000);
  useWakeLock();
  const state = live.data;
  // 会計済みを受け取った時刻はこの端末で数える。開いたときにはもう時間がたっていた会計には「ありがとう」を出し直さない。
  const [paidSince, setPaidSince] = useState<number | null>(null);
  const paidKey = state && state.phase === "paid" ? `${state.callNumber}` : null;
  useEffect(() => {
    if (!state || state.phase !== "paid") { setPaidSince(null); return; }
    setPaidSince(Date.now() - state.updatedAt > THANKS_MS ? state.updatedAt : Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paidKey]);
  const screen = now ? screenOf(state, now, paidSince) : "idle";
  return <><div className="monitor-toolbar"><EnvironmentBadge/><div className="monitor-controls"><StaffExit/></div></div><section className={styles.screen} data-screen={screen} aria-live="polite">
    {screen === "order" && state && state.phase === "order" && <OrderView state={state}/>}
    {screen === "thanks" && state && state.phase === "paid" && <div className={styles.center}>
      <p className={styles.thanks}>ありがとうございました</p>
      {state.change !== null && <p className={styles.thanksChange}>お釣り <strong>{yen(state.change)}</strong></p>}
      <p className={styles.note}>お呼び出しまで、番号札をお持ちになってお待ちください。</p>
    </div>}
    {screen === "idle" && <WelcomeScreen mode="checkout" storeName={store.name}>
      {/* 接続できないときだけ、スタッフが気づけるよう小さく出す（お客様向けの画面なので目立たせない）。 */}
      {live.error && <p className={styles.note} role="alert">{live.error}</p>}
      {displayId && displayId !== DEFAULT_DISPLAY_ID && <p className={styles.note}>表示ID：{displayId}</p>}
    </WelcomeScreen>}
  </section></>;
}

function OrderView({ state }: { state: Extract<CustomerDisplayState, { phase: "order" | "paid" }> }) {
  return <div className={styles.order}>
    <div className={styles.detail}>
      <p className={styles.number}><span>呼出番号</span><strong className="fuda">{state.callNumber}</strong></p>
      <ItemList items={state.items}/>
    </div>
    <div className={styles.amounts}>
      {state.discount > 0 && <dl className={styles.lines}>
        <div><dt>小計</dt><dd>{yen(state.subtotal)}</dd></div>
        <div><dt>割引</dt><dd>−{yen(state.discount)}</dd></div>
      </dl>}
      <p className={styles.total}><span>お会計<small>（税込）</small></span><strong data-testid="customer-total">{yen(state.total)}</strong></p>
      {state.received !== null && <dl className={styles.cash}>
        <div><dt>お預かり</dt><dd>{yen(state.received)}</dd></div>
        <div className={styles.change}><dt>お釣り</dt><dd>{state.change === null ? "—" : yen(state.change)}</dd></div>
      </dl>}
    </div>
  </div>;
}

/**
 * 品目の一覧。スクロールさせないので、枠に入る行数を実寸から求め、入りきらない分は最後の行を「ほか n 品」にまとめる。
 * 合計金額は右の欄に必ず出るので、品目が切れてもお会計はわかる。
 */
function ItemList({ items }: { items: CustomerDisplayItem[] }) {
  const ref = useRef<HTMLUListElement>(null);
  const [capacity, setCapacity] = useState(items.length);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const measure = () => {
      const row = list.firstElementChild as HTMLElement | null;
      if (!row) return;
      const height = row.getBoundingClientRect().height;
      const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
      if (height > 0) setCapacity(Math.max(1, Math.floor((list.clientHeight + gap) / (height + gap))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [items.length]);
  const overflow = items.length > capacity;
  const shown = overflow ? items.slice(0, Math.max(0, capacity - 1)) : items;
  const rest = items.slice(shown.length);
  return <ul className={styles.items} ref={ref}>
    {shown.map((item, index) => <li key={`${index}-${item.name}`}><span>{item.name}</span><small>× {item.quantity}</small><b>{yen(item.amount)}</b></li>)}
    {overflow && <li className={styles.more}><span>ほか {rest.length} 品</span><small>× {rest.reduce((sum, i) => sum + i.quantity, 0)}</small><b>{yen(rest.reduce((sum, i) => sum + i.amount, 0))}</b></li>}
  </ul>;
}
