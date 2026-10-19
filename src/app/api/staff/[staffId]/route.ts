import { api, authorize, body } from "@/lib/http";
import { saveStaff } from "@/lib/staff/service";
export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ staffId: string }> }) {
  return api(async () => {
    const user = await authorize(request, ["cashier"]);
    const { staffId } = await context.params;
    return saveStaff(staffId, user.uid, await body(request));
  });
}
