import { api, authorize, body } from "@/lib/http";
import { redeemGift } from "@/lib/lottery/gift-service";
export const runtime = "nodejs";
export async function POST(request: Request) { return api(async () => { const user = await authorize(request, ["cashier"]); return redeemGift(user.uid, await body(request)); }); }
