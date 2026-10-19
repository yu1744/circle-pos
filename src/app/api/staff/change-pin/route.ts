import { api, authorize, body } from "@/lib/http";
import { changeOwnPin } from "@/lib/staff/service";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => { const user = await authorize(request, ["cashier"]); return changeOwnPin(await body(request), user.uid); });
}
