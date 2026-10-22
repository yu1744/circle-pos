import "server-only";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { salesBounds, summarizeCancellations, summarizeSales, type SalesReport } from "./domain";
import type { Order } from "@/types/order";

/** 期間の売上を集計する。売上管理の画面と、売上のレシート印刷で同じ結果を使う。 */
export async function loadSalesReport(input: unknown): Promise<SalesReport> {
  const range = salesBounds(input);
  const orders = firebaseAdmin().db.collection("orders");
  // 同じフィールドの範囲検索と並び替えだけなので、複合インデックスは要らない。
  // 会計した日の売上と、期間内に取り消した会計（前の日に会計した分も含む）を読む。
  const [paid, refunded, cancelled] = await Promise.all([
    orders.where("paidAt", ">=", range.start).where("paidAt", "<", range.end).orderBy("paidAt").limit(10_001).get(),
    orders.where("refundedAt", ">=", range.start).where("refundedAt", "<", range.end).orderBy("refundedAt").limit(10_001).get(),
    orders.where("cancelledAt", ">=", range.start).where("cancelledAt", "<", range.end).orderBy("cancelledAt").limit(10_001).get(),
  ]);
  if (paid.size > 10_000 || refunded.size > 10_000 || cancelled.size > 10_000) throw new HttpError(400, "対象が10,000件を超えています。集計期間を短くしてください。");
  const toOrders = (snapshot: typeof paid) => snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }) as Order);
  const byId = new Map([...toOrders(paid), ...toOrders(refunded)].map(o => [o.id, o]));
  return { ...summarizeSales([...byId.values()], range.start, range.end), cancellations: summarizeCancellations(toOrders(cancelled), range.start, range.end), from: range.from, to: range.to, generatedAt: Date.now() };
}
