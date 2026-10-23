import { api, authorize, body } from "@/lib/http";
import { saveStoreLogo } from "@/lib/store/logo";

export const runtime = "nodejs";
/** 店舗ロゴの登録・取り外し（既定は責任者のみ・権限タブで切り替えられる・操作ログに記録）。 */
export async function POST(request: Request) {
  return api(async () => { const user = await authorize(request, ["cashier"]); return saveStoreLogo(user.uid, await body(request)); });
}
