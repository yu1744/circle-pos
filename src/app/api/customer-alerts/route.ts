import { createHash } from "node:crypto";
import { z } from "zod";
import { api, authorize, body } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { customerAlertSchema } from "@/lib/customer-alerts/domain";

export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => {
    const raw = await body(request) as { action?: unknown };
    if (raw.action === "list") {
      await authorize(request, ["cashier"]);
      z.object({ action: z.literal("list") }).strict().parse(raw);
      const snapshot = await firebaseAdmin().db.collection("customerAlerts").where("updatedAt", ">=", Date.now() - 30 * 60_000).orderBy("updatedAt", "desc").limit(20).get();
      return { alerts: snapshot.docs.map(doc => ({ id: doc.id, eventId: doc.get("eventId"), source: doc.get("source"), message: doc.get("message"), updatedAt: doc.get("updatedAt"), ...(doc.get("callNumber") ? { callNumber: doc.get("callNumber") } : {}) })) };
    }
    const input = customerAlertSchema.parse(raw);
    const user = await authorize(request, input.source === "kiosk" ? ["kiosk"] : input.source === "monitor" ? ["monitor"] : ["customerDisplay"]);
    const { db } = firebaseAdmin();
    // 端末ごとに最新の1件にまとめ、同じイベントの再送では増やさない。
    const id = createHash("sha256").update(`${user.uid}:${input.terminalId}:${input.source}`).digest("hex");
    const ref = db.collection("customerAlerts").doc(id);
    return db.runTransaction(async tx => {
      const existing = await tx.get(ref);
      if (existing.get("eventId") === input.eventId) return { ok: true };
      const { action: _, ...data } = input;
      const now = Date.now();
      tx.set(ref, { ...data, uid: user.uid, updatedAt: now, expiresAt: new Date(now + 24 * 60 * 60_000) });
      return { ok: true };
    });
  });
}
