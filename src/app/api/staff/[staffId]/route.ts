import { api, authorize, body } from "@/lib/http";
import { deleteStaff, saveStaff } from "@/lib/staff/service";
export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ staffId: string }> }) {
  return api(async () => {
    const user = await authorize(request, ["cashier"]);
    const { staffId } = await context.params;
    const { staffToken, ...input } = (await body(request)) as { staffToken?: unknown };
    return saveStaff(staffId, user.uid, input, staffToken, user.role === "admin");
  });
}
export async function DELETE(request: Request, context: { params: Promise<{ staffId: string }> }) {
  return api(async () => {
    const user = await authorize(request, ["cashier"]);
    const { staffId } = await context.params;
    const { staffToken } = (await body(request)) as { staffToken?: unknown };
    return deleteStaff(staffId, staffToken, user.role === "admin");
  });
}
