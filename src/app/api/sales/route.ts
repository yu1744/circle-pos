import { api, authorize, body, HttpError } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { salesBounds, summarizeSales } from "@/lib/sales/domain";
import type { Order } from "@/types/order";

export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => {
    await authorize(request, ["cashier"]);
    const range = salesBounds(await body(request));
    const snapshot = await firebaseAdmin().db.collection("orders").where("paidAt", ">=", range.start).where("paidAt", "<", range.end).orderBy("paidAt").limit(10_001).get();
    if (snapshot.size > 10_000) throw new HttpError(400, "対象が10,000件を超えています。集計期間を短くしてください。");
    return { ...summarizeSales(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }) as Order), range.start, range.end), from: range.from, to: range.to, generatedAt: Date.now() };
  });
}
