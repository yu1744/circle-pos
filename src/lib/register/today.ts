import type { Order, RegisterSession } from "@/types/order";

/**
 * 端末メニューに出す「本日の営業」（今の営業＝レジ開け〜精算）の数字。売上は営業の記録（現金・Square の売上から会計取消を引いたもの）、
 * 件数と受け渡し前の内訳は注文から数える。受け渡し前の注文は前の営業から残っていることがあるので、営業に関係なく数える。
 */
export function todaySummary(orders: Order[], session: RegisterSession | null) {
  const current = session ? orders.filter(o => o.sessionId === session.id) : [];
  const pending = orders.filter(o => o.fulfillmentStatus === "pending");
  return {
    open: !!session && session.status === "open",
    openedAt: session?.openedAt ?? null,
    sales: session ? session.cashSales - session.cashRefunds + session.squareSales : 0,
    cash: session ? session.cashSales - session.cashRefunds : 0,
    square: session?.squareSales ?? 0,
    paidCount: session?.salesCount ?? 0,
    orderCount: current.filter(o => o.fulfillmentStatus !== "cancelled" || o.paymentStatus === "refunded").length,
    unpaid: pending.filter(o => o.paymentStatus === "unpaid").length,
    cooking: pending.filter(o => o.kitchenStatus === "queued").length,
    ready: pending.filter(o => o.kitchenStatus === "ready").length,
  };
}
