import { z } from "zod";
import { api, authorize, body, HttpError } from "@/lib/http";
import { idSchema } from "@/lib/orders/domain";
import { cancelRelay, startRelay } from "@/lib/square/service";

export const runtime = "nodejs";
/** スマホの待機画面での開始（start）と、PC からの取り消し（cancel）。 */
export async function POST(request: Request, context: { params: Promise<{ relayId: string; action: string }> }) {
  return api(async () => {
    const user = await authorize(request, ["cashier", "payment"]);
    const { relayId, action } = await context.params;
    idSchema.parse(relayId);
    if (action === "start") return startRelay(relayId, z.object({ platform: z.enum(["ios", "android"]) }).parse(await body(request)).platform, user.uid);
    if (action === "cancel") return cancelRelay(relayId);
    throw new HttpError(404, "操作が見つかりません。");
  });
}
