import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { firebaseAdmin } from "@/lib/firebase/admin";
import type { Role } from "@/types/order";
import { readRequestText, RequestBodyTooLarge } from "./request-body";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export async function authorize(request: Request, roles: Role[]) {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new HttpError(401, "ログインしてください。");
  let user;
  try { user = await firebaseAdmin().auth.verifyIdToken(token, true); }
  catch { throw new HttpError(401, "認証を確認できません。再ログインしてください。"); }
  const role = user.role as Role;
  if (role !== "admin" && !roles.includes(role)) throw new HttpError(403, "この操作の権限がありません。");
  return user;
}
/** JSON の本文を読む。ふつうは 16KB まで。画像を送るAPIだけ、そのAPIの上限を maxLength で渡す。 */
export async function body(request: Request, maxLength = 16_384) {
  let raw: string;
  try { raw = await readRequestText(request, maxLength); }
  catch (error) {
    if (error instanceof RequestBodyTooLarge) throw new HttpError(413, "リクエストが大きすぎます。");
    throw error;
  }
  try { return JSON.parse(raw); } catch { throw new HttpError(400, "入力形式が不正です。"); }
}
export async function api(action: () => Promise<unknown>) {
  try { return NextResponse.json(await action(), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) {
    const status = error instanceof HttpError ? error.status : error instanceof ZodError ? 400 : 500;
    const message = error instanceof HttpError ? error.message : error instanceof ZodError ? "入力内容を確認してください。" : "処理できませんでした。接続・サーバー設定を確認して再試行してください。";
    return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
