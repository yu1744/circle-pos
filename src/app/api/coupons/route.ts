import { z } from "zod";
import { api, authorize, body } from "@/lib/http";
import { issueCoupons, listCoupons } from "@/lib/coupons/service";

export const runtime = "nodejs";
/** クーポンの発行（責任者のみ・操作ログに記録）と一覧。 */
export async function POST(request: Request) {
  return api(async () => {
    const user = await authorize(request, ["cashier"]);
    const input = (await body(request)) as { action?: unknown };
    const action = z.enum(["issue", "list"]).parse(input.action);
    if (action === "list") return listCoupons();
    const { action: _, ...rest } = input;
    return issueCoupons(user.uid, rest);
  });
}
