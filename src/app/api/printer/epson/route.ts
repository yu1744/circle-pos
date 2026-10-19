import { parsePrintResponse } from "@/lib/printer/epson";
import { nextPrint, printerAuthorized, recordPrints } from "@/lib/printer/service";

export const runtime = "nodejs";
/**
 * Epson Server Direct Print の受け口。プリンタの設定で、このURL（?key=合言葉）を指定する。
 * GetRequest には印刷する内容（なければ空）を、SetResponse には空の応答を返す。
 */
export async function POST(request: Request) {
  if (!printerAuthorized(request)) return new Response("unauthorized", { status: 401 });
  const form = new URLSearchParams(await request.text());
  const printerId = (form.get("ID") ?? "").slice(0, 64).replace(/[^\w-]/g, "");
  const xml = (body: string) => new Response(body, { headers: { "Content-Type": "text/xml; charset=utf-8", "Cache-Control": "no-store" } });
  try {
    if (form.get("ConnectionType") === "GetRequest") return xml(await nextPrint(printerId));
    if (form.get("ConnectionType") === "SetResponse") { await recordPrints(printerId, parsePrintResponse(form.get("ResponseFile") ?? "")); return xml(""); }
    return new Response("bad request", { status: 400 });
  } catch {
    return new Response("error", { status: 500 });
  }
}
