import { z } from "zod";
import { api, authorize, body } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { requirePermission } from "@/lib/permissions/service";
import { staffTokenSchema } from "@/lib/staff/domain";
import { recommendationRulesSchema } from "@/lib/recommendations/domain";
import { audit } from "@/lib/audit/service";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => {
    const user = await authorize(request, ["cashier"]);
    const { rules, staffToken } = z.object({ rules: recommendationRulesSchema, staffToken: staffTokenSchema }).strict().parse(await body(request));
    const { db } = firebaseAdmin();
    return db.runTransaction(async tx => {
      const staff = await requirePermission(tx, staffToken, "menuEdit");
      tx.set(db.collection("settings").doc("recommendations"), { rules, updatedAt: Date.now(), updatedBy: user.uid });
      audit(tx, "settings.recommendations", { uid: user.uid, ...staff, target: { type: "settings", id: "recommendations" }, details: { count: rules.length } });
      return { ok: true };
    });
  });
}
