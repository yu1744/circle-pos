import { z } from "zod";
import { api, authorize, body, HttpError } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { idSchema } from "@/lib/orders/domain";
import { reportRows } from "@/lib/register/domain";
import { printNow, storeName } from "@/lib/printer/service";
import type { RegisterSession } from "@/types/order";

export const runtime = "nodejs";
const schema = z.discriminatedUnion("kind", [z.object({ kind: z.literal("report"), sessionId: idSchema }), z.object({ kind: z.literal("test") })]);
/** 注文にかかわらない印刷（精算レポート・テスト印刷）をレシートプリンタに予約する。 */
export async function POST(request: Request) {
  return api(async () => {
    await authorize(request, ["cashier"]);
    const input = schema.parse(await body(request));
    if (input.kind === "test") return printNow({ kind: "test", data: { storeName: storeName(), requestedAt: Date.now() } });
    const doc = await firebaseAdmin().db.collection("registerSessions").doc(input.sessionId).get();
    if (!doc.exists || doc.get("status") !== "closed") throw new HttpError(404, "精算済みの営業が見つかりません。");
    return printNow({ kind: "report", data: { storeName: storeName(), title: "精算レポート", rows: reportRows({ ...doc.data(), id: doc.id } as RegisterSession), printedAt: Date.now() } });
  });
}
