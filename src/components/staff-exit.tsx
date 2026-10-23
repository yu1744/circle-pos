"use client";
import { useRef, useState } from "react";
import { signOut } from "firebase/auth";
import { LayoutGrid, LogOut, UserRound } from "lucide-react";
import { firebaseClient } from "@/lib/firebase/client";
import { staffCodeSchema, staffPinSchema } from "@/lib/staff/domain";
import { Keypad, NumericInput } from "./keypad";
import { post, useSession } from "./session";
import { Dialog } from "./ui";

/**
 * お客様に見える端末（セルフ注文・呼出表示）の右上の「従業員」。お客様が端末から出られないよう、
 * 従業員の ID とパスを確かめてから「端末メニューに戻る」「ログアウト」を選ばせる（ログアウトのボタンは直接出さない）。
 */
export function StaffExit() {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(""); const [pin, setPin] = useState("");
  const [verified, setVerified] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const guard = useRef(false);
  if (!session.user) return null;
  const close = () => { setOpen(false); setCode(""); setPin(""); setVerified(null); setError(""); };
  const valid = staffCodeSchema.safeParse(code).success && staffPinSchema.safeParse(pin).success;
  async function verify() {
    if (guard.current || !valid) return;
    guard.current = true; setBusy(true); setError("");
    try { const result = await post<{ staffName: string }>("/api/staff/verify", { code, pin }); setVerified(result.staffName); setPin(""); }
    catch (e) { setError((e as Error).message); setPin(""); }
    finally { guard.current = false; setBusy(false); }
  }
  return <>
    <button type="button" className="topbar-action" aria-label="従業員" onClick={() => setOpen(true)}><UserRound size={18}/><span>従業員</span></button>
    <Dialog open={open} title={verified ? `${verified}さん、操作を選んでください` : "従業員のIDとパスを入力してください"} onClose={close}>
      {verified ? <div className="staff-exit-actions">
        <a className="button" href="/"><LayoutGrid size={20}/>端末メニューに戻る</a>
        <button type="button" className="secondary" onClick={() => { close(); void signOut(firebaseClient().auth); }}><LogOut size={20}/>この端末からログアウト</button>
        <button type="button" className="secondary" onClick={close}>閉じる（この画面に戻る）</button>
      </div> : <form className="staff-sign-in" onSubmit={e => { e.preventDefault(); void verify(); }}>
        <p>お客様用の画面を離れるときは、従業員が ID とパスを入れてください。</p>
        <label className="modal-field">ID<NumericInput label="ID" kind="code" value={code} onChange={setCode} autoFocus/></label>
        <label className="modal-field">パス<NumericInput label="パス" kind="code" value={pin} onChange={setPin} password/></label>
        <Keypad/>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={close}>やめる</button>
          <button type="submit" disabled={busy || !valid}>{busy ? "確かめています…" : "確かめる"}</button>
        </div>
      </form>}
    </Dialog>
  </>;
}
