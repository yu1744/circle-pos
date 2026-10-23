import { api, authorize, body } from "@/lib/http";
import { saveStoreSettings } from "@/lib/store/service";

export const runtime = "nodejs";
/** 店舗の情報（レシートの発行者）を保存する（既定は責任者のみ・権限タブで切り替えられる・操作ログに記録）。 */
export async function POST(request: Request) {
  return api(async () => { const user = await authorize(request, ["cashier"]); return saveStoreSettings(user.uid, await body(request)); });
}
