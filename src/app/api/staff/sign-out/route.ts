import { api, authorize, body } from "@/lib/http";
import { signOutStaff } from "@/lib/staff/service";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => { await authorize(request, ["cashier", "kiosk"]); return signOutStaff(await body(request)); });
}
