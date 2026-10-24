import { api, authorize, body } from "@/lib/http";
import { squareCallback } from "@/lib/square/service";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => { const user = await authorize(request, ["cashier", "payment"]); return squareCallback(await body(request), user.uid); });
}
