import { api, authorize, body } from "@/lib/http";
import { loadSalesReport } from "@/lib/sales/service";

export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => {
    await authorize(request, ["cashier"]);
    return loadSalesReport(await body(request));
  });
}
