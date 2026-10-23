import { z } from "zod";
import { api, authorize, body } from "@/lib/http";
import { issueCoupons, listCoupons, reprintCoupon } from "@/lib/coupons/service";
import { staffTokenSchema } from "@/lib/staff/domain";

export const runtime = "nodejs";
/** クーポンの発行（既定は責任者のみ）・再印刷（担当者）・一覧。発行と再印刷は操作ログに記録する。 */
export async function POST(request: Request) {
  return api(async () => {
    const user = await authorize(request, ["cashier"]);
    const input = (await body(request)) as { action?: unknown };
    const action = z.enum(["issue", "list", "reprint"]).parse(input.action);
    if (action === "list") return listCoupons();
    if (action === "reprint") return reprintCoupon(user.uid, z.object({ code: z.string().regex(/^CPN-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/), staffToken: staffTokenSchema }).parse(input));
    const { action: _, ...rest } = input;
    return issueCoupons(user.uid, rest);
  });
}
