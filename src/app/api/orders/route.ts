import { api, authorize, body } from "@/lib/http";
import { createOrder } from "@/lib/orders/service";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => { const user = await authorize(request, ["kiosk"]); return createOrder(user.uid, await body(request)); });
}
