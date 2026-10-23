import { api, authorize, body } from "@/lib/http";
import { publishCustomerDisplay } from "@/lib/customer-display/service";

export const runtime = "nodejs";
/** 受付・会計で選んでいる注文（呼出番号・品目・金額・お預かり・お釣り）を、お客様表示の端末へ送る。 */
export async function POST(request: Request) {
  return api(async () => { await authorize(request, ["cashier"]); return publishCustomerDisplay(await body(request)); });
}
