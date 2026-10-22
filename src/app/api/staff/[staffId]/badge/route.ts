import { api, authorize, body } from "@/lib/http";
import { issueStaffBadge } from "@/lib/staff/service";
export const runtime = "nodejs";
/** 担当者カード（QR）の発行・再発行（責任者のみ）。レシートプリンタに印刷する。 */
export async function POST(request: Request, context: { params: Promise<{ staffId: string }> }) {
  return api(async () => {
    const user = await authorize(request, ["cashier"]);
    const { staffId } = await context.params;
    const { staffToken } = (await body(request)) as { staffToken?: unknown };
    return issueStaffBadge(staffId, user.uid, staffToken);
  });
}
