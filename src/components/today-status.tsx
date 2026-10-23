"use client";
import { useRegisterSession, useRegisterState } from "@/hooks/use-register";
import { useCashierOrders } from "@/hooks/use-live";
import { useWaitEstimate } from "@/hooks/use-wait";
import { todaySummary } from "@/lib/register/today";
import { yen } from "./ui";
import styles from "./today-status.module.css";

const clock = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" }).format(at);

/**
 * 端末メニューの「本日の営業」。営業中かどうか・売上・件数と、受け渡し前の注文の内訳、待ち時間の目安を、開く画面を選ぶ前に見られるようにする。
 * 売上と注文は受付・会計アカウントだけが読めるので、端末メニューではその端末のときだけ出す。
 */
export function TodayStatus() {
  const register = useRegisterState();
  const sessionId = register.data?.sessionId ?? null;
  const { session } = useRegisterSession(sessionId);
  const orders = useCashierOrders(sessionId);
  const wait = useWaitEstimate();
  const today = todaySummary(orders.data, session);
  const tiles: [string, string, string?][] = [
    ["売上", yen(today.sales), `現金 ${yen(today.cash)}・Square ${yen(today.square)}`],
    ["会計", `${today.paidCount}件`, `注文 ${today.orderCount}件`],
    ["未会計", `${today.unpaid}件`],
    ["調理待ち", `${today.cooking}件`],
    ["受取待ち", `${today.ready}件`],
    ["待ち時間の目安", wait === null ? "—" : `約${wait}分`],
  ];
  return <section className={styles.today} aria-label="本日の営業">
    <div className={`${styles.state} ${today.open ? styles.open : ""}`}>
      <span>本日の営業</span>
      <b>{register.loading ? "確認中…" : today.open ? "営業中" : "準備中"}</b>
      <small>{today.open && today.openedAt ? `${clock(today.openedAt)} レジ開け` : "レジ開けすると、売上と件数が出ます"}</small>
    </div>
    <dl className={styles.tiles}>{tiles.map(([label, value, note]) => <div key={label}><dt>{label}</dt><dd>{value}</dd>{note && <small>{note}</small>}</div>)}</dl>
  </section>;
}
