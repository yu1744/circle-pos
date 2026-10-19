import type { ReactNode } from "react";
import { fixtures } from "./fixtures";
export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }
export function SessionProvider({ children }: { children: ReactNode }) { return <>{children}</>; }
export function useSession() {
  const role = fixtures().role === undefined ? "cashier" : fixtures().role;
  return { user: role ? ({ uid: "ui-test" } as never) : null, role: role ?? null, loading: false };
}
export async function post<T>(path: string): Promise<T> { return (fixtures().responses?.[path] ?? { ok: true }) as T; }
export function RoleGate({ children }: { children: ReactNode }) { return <>{children}</>; }
