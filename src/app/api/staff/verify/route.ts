import { api, authorize, body } from "@/lib/http";
import { verifyStaffForTerminal } from "@/lib/staff/service";
export const runtime = "nodejs";
/** セルフ注文・呼出表示の「従業員」。ID とパスを確かめる（切り替えのトークンは出さない）。 */
export async function POST(request: Request) {
  return api(async () => { const user = await authorize(request, ["kiosk", "monitor", "cashier", "customerDisplay"]); return verifyStaffForTerminal(user.uid, await body(request)); });
}
