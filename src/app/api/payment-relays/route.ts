import { z } from "zod";
import { api, authorize, body } from "@/lib/http";
import { idSchema } from "@/lib/orders/domain";
import { staffTokenSchema } from "@/lib/staff/domain";
import { createRelay } from "@/lib/square/service";

export const runtime = "nodejs";
/** PC の受付・会計で選んだ Square 決済を、スマホの「決済待機」画面へ送る。 */
export async function POST(request: Request) {
  return api(async () => {
    const user = await authorize(request, ["cashier"]);
    return createRelay(user.uid, z.object({ orderId: idSchema, staffToken: staffTokenSchema }).parse(await body(request)));
  });
}
