import { api, authorize, body } from "@/lib/http";
import { saveCampaign } from "@/lib/coupons/campaign-service";

export const runtime = "nodejs";
/** 購入時のクーポン発券の設定（責任者のみ・操作ログに記録）。 */
export async function POST(request: Request) {
  return api(async () => { const user = await authorize(request, ["cashier"]); return saveCampaign(user.uid, await body(request, 65_536)); });
}
