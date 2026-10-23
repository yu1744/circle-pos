import { z } from "zod";
import { api, authorize, body, HttpError } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { orderIdFromQr } from "@/lib/devices/domain";
import { requireStaff } from "@/lib/staff/service";
import { staffTokenSchema } from "@/lib/staff/domain";
import { summarizeSurveys, surveySchema } from "@/lib/surveys/domain";

export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => {
    const input = await body(request) as { action?: unknown };
    const { db } = firebaseAdmin();
    if (input.action === "list") {
      await authorize(request, ["cashier"]);
      const { staffToken } = z.object({ action: z.literal("list"), staffToken: staffTokenSchema }).strict().parse(input);
      return db.runTransaction(async tx => {
        await requireStaff(tx, staffToken, { manager: true });
        // 一覧は最新100件、集計は全件（集計に使う項目だけ読む）。
        const [snapshot, all] = await Promise.all([tx.get(db.collection("surveyResponses").orderBy("createdAt", "desc").limit(100)), tx.get(db.collection("surveyResponses").select("department", "rating", "reasons"))]);
        return { summary: summarizeSurveys(all.docs.map(doc => ({ department: doc.get("department"), rating: doc.get("rating"), reasons: doc.get("reasons") }))), responses: snapshot.docs.map(doc => ({ id: doc.id, ...(doc.get("department") ? { department: doc.get("department") } : {}), rating: doc.get("rating"), reasons: doc.get("reasons") ?? [], reasonOther: doc.get("reasonOther") ?? "", ...(doc.get("returnVisit") ? { returnVisit: doc.get("returnVisit") } : {}), comment: doc.get("comment"), createdAt: doc.get("createdAt"), ...(doc.get("callNumber") ? { callNumber: doc.get("callNumber") } : {}) })) };
      });
    }
    const data = surveySchema.parse(input);
    const orderId = data.ticket ? orderIdFromQr(data.ticket) : null;
    if (data.ticket && !orderId) throw new HttpError(400, "番号札のQRを確認してください。");
    const ref = db.collection("surveyResponses").doc(orderId ?? `general-${data.requestId}`);
    return db.runTransaction(async tx => {
      const existing = await tx.get(ref);
      if (existing.exists) return { ok: true, alreadySubmitted: true };
      const order = orderId ? await tx.get(db.collection("orders").doc(orderId)) : null;
      if (orderId && !order?.exists) throw new HttpError(404, "この番号札の注文が見つかりません。");
      tx.create(ref, { department: data.department, rating: data.rating, reasons: data.reasons, reasonOther: data.reasonOther, comment: data.comment, createdAt: Date.now(), ...(order ? { orderId, callNumber: order.get("callNumber") } : {}) });
      return { ok: true };
    });
  });
}
