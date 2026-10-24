import { parsePrintResponse } from "@/lib/printer/epson";
import { nextPrint, printerAuthorized, recordPrints } from "@/lib/printer/service";
import { readRequestText, RequestBodyTooLarge } from "@/lib/request-body";

export const runtime = "nodejs";
/**
 * Epson Server Direct Print の受け口。プリンタの設定で、このURL（?key=合言葉）を指定する。
 * GetRequest には印刷する内容（なければ空）を、SetResponse には空の応答を返す。
 */
export async function POST(request: Request) {
  if (!printerAuthorized(request)) return new Response("unauthorized", { status: 401 });
  let raw: string;
  try { raw = await readRequestText(request, 65_536); }
  catch (error) { return new Response("bad request", { status: error instanceof RequestBodyTooLarge ? 413 : 400 }); }
  const form = new URLSearchParams(raw);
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
