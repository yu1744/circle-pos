import { api, authorize, body, HttpError } from "@/lib/http";
import { checkRegister, closeRegister, openRegister, recordMovement } from "@/lib/register/service";
export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ action: string }> }) {
  return api(async () => {
    const { action } = await context.params;
    const user = await authorize(request, ["cashier"]);
    const data = await body(request);
    if (action === "open") return openRegister(user.uid, data);
    if (action === "movement") return recordMovement(user.uid, data);
    if (action === "check") return checkRegister(user.uid, data);
    if (action === "close") return closeRegister(user.uid, data);
    throw new HttpError(404, "操作が見つかりません。");
  });
}
