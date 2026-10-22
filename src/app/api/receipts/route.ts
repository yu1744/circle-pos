import { api, authorize, body } from "@/lib/http";
import { issueManualReceipt } from "@/lib/receipts/service";
export const runtime = "nodejs";
/** 金額を入力した領収書の発行（担当者が必要・操作ログに記録）。 */
export async function POST(request: Request) {
  return api(async () => { const user = await authorize(request, ["cashier"]); return issueManualReceipt(user.uid, await body(request)); });
}
