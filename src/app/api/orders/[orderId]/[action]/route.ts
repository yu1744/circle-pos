import { z } from "zod";
import { api, authorize, body, HttpError } from "@/lib/http";
import { idSchema } from "@/lib/orders/domain";
import { transition } from "@/lib/orders/service";
import { reconcileSquare, startSquare } from "@/lib/square/service";
export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ orderId: string; action: string }> }) {
  return api(async () => {
    const { orderId, action } = await context.params;
    idSchema.parse(orderId);
    const user = await authorize(request, (action === "ready" || action === "undo-ready") ? ["kitchen"] : ["cashier"]);
    if (action === "cancel") {
      const data = z.object({ reason: z.string().trim().min(1).max(200) }).parse(await body(request));
      return transition(orderId, action, user.uid, data);
    }
    if (action === "undo-ready") {
      const data = z.object({ readyAt: z.number().int().nonnegative() }).parse(await body(request));
      return transition(orderId, action, user.uid, data);
    }
    if (action === "ready" || action === "cash-payment" || action === "complete") return transition(orderId, action, user.uid);
    if (action === "square-start") {
      const data = z.object({ platform: z.enum(["ios", "android"]) }).parse(await body(request));
      return startSquare(orderId, data.platform, user.uid);
    }
    if (action === "square-reconcile") {
      const data = z.object({ transactionId: z.string().regex(/^[a-zA-Z0-9_-]{1,192}$/).optional(), confirmNoCharge: z.boolean().optional() }).parse(await body(request));
      return reconcileSquare(orderId, user.uid, data);
    }
    throw new HttpError(404, "操作が見つかりません。");
  });
}
