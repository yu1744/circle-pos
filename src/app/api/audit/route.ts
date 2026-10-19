import { api, authorize, body, HttpError } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { auditQuerySchema, type AuditEntry } from "@/lib/audit/domain";
import { salesBounds } from "@/lib/sales/domain";
import { requireStaff } from "@/lib/staff/service";

export const runtime = "nodejs";
/** 操作ログは責任者だけが読める。Firestoreのルールでは誰も直接読めないので、ここで責任者かを確かめて返す。 */
export async function POST(request: Request) {
  return api(async () => {
    await authorize(request, ["cashier"]);
    const query = auditQuerySchema.parse(await body(request));
    const { db } = firebaseAdmin();
    await db.runTransaction(tx => requireStaff(tx, query.staffToken, { manager: true }));
    const range = salesBounds({ from: query.from, to: query.to });
    const snapshot = await db.collection("auditLogs").where("at", ">=", range.start).where("at", "<", range.end).orderBy("at", "desc").limit(2001).get();
    if (snapshot.size > 2000) throw new HttpError(400, "対象が2,000件を超えています。期間を短くしてください。");
    const entries = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }) as AuditEntry).filter(e => !query.group || e.action.startsWith(query.group));
    return { entries, from: range.from, to: range.to };
  });
}
