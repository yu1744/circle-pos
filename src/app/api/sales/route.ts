import { api, authorize, body, HttpError } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { salesBounds, summarizeCancellations, summarizeSales } from "@/lib/sales/domain";
import type { Order } from "@/types/order";

export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => {
    await authorize(request, ["cashier"]);
    const range = salesBounds(await body(request));
    const orders = firebaseAdmin().db.collection("orders");
    // 同じフィールドの範囲検索と並び替えだけなので、複合インデックスは要らない。
    const [paid, cancelled] = await Promise.all([
      orders.where("paidAt", ">=", range.start).where("paidAt", "<", range.end).orderBy("paidAt").limit(10_001).get(),
      orders.where("cancelledAt", ">=", range.start).where("cancelledAt", "<", range.end).orderBy("cancelledAt").limit(10_001).get(),
    ]);
    if (paid.size > 10_000 || cancelled.size > 10_000) throw new HttpError(400, "対象が10,000件を超えています。集計期間を短くしてください。");
    const toOrders = (snapshot: typeof paid) => snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }) as Order);
    return { ...summarizeSales(toOrders(paid), range.start, range.end), cancellations: summarizeCancellations(toOrders(cancelled), range.start, range.end), from: range.from, to: range.to, generatedAt: Date.now() };
  });
}
