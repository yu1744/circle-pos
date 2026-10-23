import { z } from "zod";
import { api, authorize, body, HttpError } from "@/lib/http";
import { idSchema } from "@/lib/orders/domain";
import { staffTokenSchema } from "@/lib/staff/domain";
import { applyDiscount, issueReceipt, issueSaleReceipt, reprintTicket, transition } from "@/lib/orders/service";
import { reconcileSquare, startSquare } from "@/lib/square/service";
import { applyCoupon } from "@/lib/coupons/service";
import { completeSquareManually } from "@/lib/square/manual";
import { editOrder } from "@/lib/orders/edit-service";
export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ orderId: string; action: string }> }) {
  return api(async () => {
    const { orderId, action } = await context.params;
    idSchema.parse(orderId);
    // 番号札を印刷できなかったとき、セルフ注文の端末でもスタッフが再印刷・キャンセルできる（どちらも担当者のIDとパスが必要）。
    const user = await authorize(request, (action === "ready" || action === "undo-ready") ? ["kitchen"] : action === "reprint" || action === "cancel" ? ["cashier", "kiosk"] : ["cashier"]);
    if (action === "cancel" || action === "refund") {
      const data = z.object({ reason: z.string().trim().min(1).max(200), staffToken: staffTokenSchema }).parse(await body(request));
      return transition(orderId, action, user.uid, data);
    }
    if (action === "undo-ready") {
      const data = z.object({ readyAt: z.number().int().nonnegative() }).parse(await body(request));
      return transition(orderId, action, user.uid, data);
    }
    if (action === "cash-payment") return transition(orderId, action, user.uid, z.object({ staffToken: staffTokenSchema, received: z.number().int().min(0).max(10_000_000).optional() }).parse(await body(request)));
    if (action === "sale-receipt") return issueSaleReceipt(orderId, user.uid, z.object({ staffToken: staffTokenSchema, print: z.boolean().optional() }).parse(await body(request)));
    if (action === "ready" || action === "complete") return transition(orderId, action, user.uid);
    if (action === "discount") {
      const data = z.object({ type: z.enum(["amount", "percent"]), value: z.number().int().min(0).max(100_000), reason: z.string().trim().max(200), staffToken: staffTokenSchema })
        .refine(v => v.type === "amount" || v.value <= 100, { message: "割引率は100%以下で入力してください。" }).parse(await body(request));
      return applyDiscount(orderId, user.uid, data);
    }
    if (action === "coupon") return applyCoupon(orderId, user.uid, z.object({ code: z.string().regex(/^CPN-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/), staffToken: staffTokenSchema }).parse(await body(request)));
    if (action === "reprint") return reprintTicket(orderId, user.uid, z.object({ staffToken: staffTokenSchema }).parse(await body(request)).staffToken);
    if (action === "receipt") return issueReceipt(orderId, user.uid, z.object({ staffToken: staffTokenSchema, print: z.boolean().optional(), to: z.string().max(40).optional(), note: z.string().max(40).optional(), layout: z.enum(["roll", "landscape"]).optional() }).parse(await body(request)));
    if (action === "square-start") {
      const data = z.object({ platform: z.enum(["ios", "android"]), staffToken: staffTokenSchema }).parse(await body(request));
      return startSquare(orderId, data.platform, user.uid, data.staffToken);
    }
    if (action === "edit") return editOrder(orderId, user.uid, await body(request));
    if (action === "square-manual") return completeSquareManually(orderId, user.uid, await body(request));
    if (action === "square-reconcile") {
      const data = z.object({ transactionId: z.string().regex(/^[a-zA-Z0-9_-]{1,192}$/).optional(), confirmNoCharge: z.boolean().optional(), staffToken: staffTokenSchema.optional() }).parse(await body(request));
      return reconcileSquare(orderId, user.uid, data);
    }
    throw new HttpError(404, "操作が見つかりません。");
  });
}
