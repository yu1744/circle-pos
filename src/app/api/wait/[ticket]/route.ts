import { NextResponse } from "next/server";
import { orderIdFromQr } from "@/lib/devices/domain";
import { waitStatus } from "@/lib/wait/service";

export const runtime = "nodejs";
/** 番号札の QR から開く待ち状況。ログイン不要（お客様のスマートフォンから見る）。 */
export async function GET(_request: Request, context: { params: Promise<{ ticket: string }> }) {
  const headers = { "Cache-Control": "no-store" };
  const orderId = orderIdFromQr((await context.params).ticket);
  if (!orderId) return NextResponse.json({ status: "not-found" }, { headers });
  try { return NextResponse.json(await waitStatus(orderId), { headers }); }
  catch { return NextResponse.json({ error: "待ち状況を確認できませんでした。" }, { status: 500, headers }); }
}
