import { api, authorize, body } from "@/lib/http";
import { saveDeviceSettings } from "@/lib/devices/service";

export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => { const user = await authorize(request, ["cashier"]); return saveDeviceSettings(user.uid, await body(request)); });
}
