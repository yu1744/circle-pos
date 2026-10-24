"use client";
import { LoadingIndicator } from "./loading-indicator";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { onIdTokenChanged, signInWithEmailAndPassword, signOut, type User } from "firebase/auth";
import { firebaseClient, firebaseConfigured } from "@/lib/firebase/client";
import type { Role, TerminalRole } from "@/types/order";
import { LogIn, ShieldCheck } from "lucide-react";

type Session = { user: User | null; role: Role | null; loading: boolean };
const Context = createContext<Session>({ user: null, role: null, loading: true });
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ user: null, role: null, loading: firebaseConfigured });
  useEffect(() => {
    if (!firebaseConfigured) return;
    let revision = 0;
    const unsubscribe = onIdTokenChanged(firebaseClient().auth, async user => {
      const current = ++revision;
      try {
        const token = user ? await user.getIdTokenResult() : null;
        if (current === revision) setSession({ user, role: (token?.claims.role as Role) || null, loading: false });
      } catch { if (current === revision) setSession({ user: null, role: null, loading: false }); }
    });
    return () => { revision++; unsubscribe(); };
  }, []);
  return <Context.Provider value={session}>{children}</Context.Provider>;
}
export const useSession = () => useContext(Context);
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export async function post<T = { ok: boolean }>(path: string, data: unknown = {}, method: "POST" | "DELETE" = "POST"): Promise<T> {
  const user = firebaseClient().auth.currentUser;
  if (!user) throw new Error("ログインしてください。");
  const response = await fetch(path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify(data), signal: AbortSignal.timeout(45_000) });
  const result = await response.json();
  if (!response.ok) throw new ApiError(response.status, result.error || "処理できませんでした。");
  return result as T;
}
export function RoleGate({ role, additionalRoles = [], children }: { role: TerminalRole; additionalRoles?: TerminalRole[]; children: ReactNode }) {
  const session = useSession();
  if (!firebaseConfigured) return <div className="setup-card"><ShieldCheck size={40}/><p className="eyebrow">初期設定</p><h1>端末設定が必要です</h1><p>Firebaseの接続設定が必要です。<br/>READMEに従って環境変数を設定すると、この画面を利用できます。</p><a className="button secondary" href="/">画面一覧へ</a></div>;
  if (session.loading) return <LoadingIndicator description="認証を確認しています…" fullPage/>;
  if (!session.user) return <Login role={role}/>;
  if (session.role !== role && session.role !== "admin" && !additionalRoles.includes(session.role as TerminalRole)) return <div className="setup-card"><ShieldCheck size={40}/><h1>この端末の権限を確認してください</h1><p>この画面には「{[role, ...additionalRoles].join(" / ")}」の権限が必要です。</p><button onClick={() => signOut(firebaseClient().auth)}>別のアカウントでログイン</button><a href="/">画面一覧へ</a></div>;
  return <>{children}</>;
}
function Login({ role }: { role: Role }) {
  return <div className="setup-card"><div className="brand-icon"><LogIn/></div><p className="eyebrow">端末ログイン / {role}</p><h1>スタッフログイン</h1><p>運営スタッフが端末の利用を開始してください。</p>
    <LoginForm/>
    {/* お客様向け画面は端末メニューへのリンクを出さないため、ログアウト後の戻り口をここに置く。 */}
    <a href="/">画面一覧へ</a>
  </div>;
}
/** 端末アカウントのメールアドレスとパスワードでログインする。どの役割かはアカウントの設定で決まる。 */
export function LoginForm() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <form onSubmit={async event => {
      event.preventDefault(); setBusy(true); setError("");
      const data = new FormData(event.currentTarget);
      try { await signInWithEmailAndPassword(firebaseClient().auth, String(data.get("email")), String(data.get("password"))); }
      catch { setError("ログインできませんでした。メールアドレス・パスワードと接続を確認してください。"); }
      finally { setBusy(false); }
    }}>
      <label>メールアドレス<input name="email" type="email" autoComplete="username" required/></label>
      <label>パスワード<input name="password" type="password" autoComplete="current-password" required/></label>
      {error && <p className="alert" role="alert">{error}</p>}
      <button disabled={busy} type="submit">{busy ? "ログイン中…" : "この端末で利用する"}</button>
    </form>;
}
