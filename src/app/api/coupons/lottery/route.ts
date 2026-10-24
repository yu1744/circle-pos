import { api, authorize, body } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { saveLottery } from "@/lib/lottery/service";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => {
    const user = await authorize(request, ["cashier"]);
    const input = await body(request) as { action?: unknown };
    if (input.action === "list") { const doc = await firebaseAdmin().db.collection("settings").doc("lottery").get(); return { settings: doc.data() ?? null }; }
    return saveLottery(user.uid, input);
  });
}
