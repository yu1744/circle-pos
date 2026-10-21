import { z } from "zod";
import { api, authorize, body } from "@/lib/http";
import { idSchema } from "@/lib/orders/domain";
import { printJobResult } from "@/lib/printer/service";

export const runtime = "nodejs";
/** 印刷予約の結果（印刷待ち・送信済み・印刷済み・失敗）。セルフ注文の画面が番号札を印刷できたかを確かめる。 */
export async function POST(request: Request) {
  return api(async () => { await authorize(request, ["kiosk", "cashier"]); return printJobResult(z.object({ jobId: idSchema }).parse(await body(request)).jobId); });
}
