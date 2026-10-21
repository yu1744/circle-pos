import { api, authorize, body } from "@/lib/http";
import { signInStaff } from "@/lib/staff/service";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => { const user = await authorize(request, ["cashier", "kiosk"]); return signInStaff(user.uid, await body(request)); });
}
