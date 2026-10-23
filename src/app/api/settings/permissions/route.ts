import { api, authorize, body } from "@/lib/http";
import { savePermissions } from "@/lib/permissions/service";

export const runtime = "nodejs";
/** 権限（操作ごとに責任者だけか、担当者ならだれでもか）を保存する（いつも責任者のみ・操作ログに記録）。 */
export async function POST(request: Request) {
  return api(async () => { const user = await authorize(request, ["cashier"]); return savePermissions(user.uid, await body(request)); });
}
