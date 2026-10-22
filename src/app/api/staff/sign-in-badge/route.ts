import { api, authorize, body } from "@/lib/http";
import { signInStaffWithBadge } from "@/lib/staff/service";
export const runtime = "nodejs";
/** 担当者カード（QR）での切り替え。QR リーダーは会計の端末にだけあるので、cashier だけが使える。 */
export async function POST(request: Request) {
  return api(async () => { const user = await authorize(request, ["cashier"]); return signInStaffWithBadge(user.uid, await body(request)); });
}
