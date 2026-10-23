import type { ReactNode } from "react";
import { fixtures } from "./fixtures";
export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }
export function SessionProvider({ children }: { children: ReactNode }) { return <>{children}</>; }
export function useSession() {
  const role = fixtures().role === undefined ? "cashier" : fixtures().role;
  return { user: role ? ({ uid: "ui-test" } as never) : null, role: role ?? null, loading: false };
}
/**
 * 送った内容は window.__posts に残す（テストで確かめる）。返す値が { __error: "…" } なら、サーバーのエラーとして投げる。
 */
export async function post<T>(path: string, body?: unknown): Promise<T> {
  const w = window as unknown as { __posts?: { path: string; body: unknown }[] };
  (w.__posts ??= []).push({ path, body });
  const response = fixtures().responses?.[path] as { __error?: string } | undefined;
  if (response?.__error) throw new ApiError(409, response.__error);
  return (response ?? { ok: true }) as T;
}
export function RoleGate({ children }: { children: ReactNode }) { return <>{children}</>; }
/** ログインの入力欄（UI テストでは送らない）。 */
export function LoginForm() {
  return <form onSubmit={event => event.preventDefault()}>
    <label>メールアドレス<input name="email" type="email" required/></label>
    <label>パスワード<input name="password" type="password" required/></label>
    <button type="submit">この端末で利用する</button>
  </form>;
}
