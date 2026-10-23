"use client";
import { useRef, useState } from "react";
import { signOut } from "firebase/auth";
import { LayoutGrid, LogOut, UserRound } from "lucide-react";
import { firebaseClient } from "@/lib/firebase/client";
import { staffBadgeFromQr, staffCodeSchema, staffPinSchema } from "@/lib/staff/domain";
import { CameraQrButton } from "./camera-qr";
import { Keypad, KeypadProvider, NumericInput } from "./keypad";
import { post, useSession } from "./session";
import { ConfirmDialog, Dialog } from "./ui";
import { ReloadButton } from "./reload-button";

/**
 * お客様に見える端末（セルフ注文・呼出表示）の右上の「従業員」。お客様が端末から出られないよう、
 * 従業員の ID とパスを確かめてから「端末メニューに戻る」「ログアウト」を選ばせる（ログアウトのボタンは直接出さない）。
 * 上部バーは本文のテンキーの外にあるので、ここで KeypadProvider を持つ（テンキーで ID とパスを入れられるように）。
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
  async function verify(badge?: string) {
    if (guard.current || (!badge && !valid)) return;
    guard.current = true; setBusy(true); setError("");
    try { const result = await post<{ staffName: string }>("/api/staff/verify", badge ? { badge } : { code, pin }); setVerified(result.staffName); setPin(""); }
    catch (e) { setError((e as Error).message); setPin(""); }
    finally { guard.current = false; setBusy(false); }
  }
  return <KeypadProvider>
    <button type="button" className="topbar-action" aria-label="従業員" onClick={() => setOpen(true)}><UserRound size={18}/><span>従業員</span></button>
    <ConfirmDialog open={open && !verified} title="従業員のIDとパスを入力してください" confirmLabel={busy ? "確かめています…" : "確かめる"} busy={busy} confirmDisabled={!valid} onCancel={close} onConfirm={() => void verify()}>
      <p>お客様用の画面を離れるときは、従業員が ID とパスを入れてください。</p>
      <CameraQrButton label="担当者QRをカメラで読み取る" title="担当者カードを読み取る" facingMode="user" parse={staffBadgeFromQr} disabled={busy} onRead={badge => void verify(badge)}/>
      <form className="staff-sign-in" onSubmit={e => { e.preventDefault(); void verify(); }}>
        <label className="modal-field">ID<NumericInput label="ID" kind="code" value={code} onChange={setCode} autoFocus/></label>
        <label className="modal-field">パス<NumericInput label="パス" kind="code" value={pin} onChange={setPin} password/></label>
        <button type="submit" hidden/>
      </form>
      <Keypad/>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
    <Dialog open={open && !!verified} title={`${verified ?? ""}さん、操作を選んでください`} onClose={close}>
      <div className="staff-exit-actions">
        <ReloadButton inMenu/>
        <a className="button" href="/"><LayoutGrid size={20}/>端末メニューに戻る</a>
        <button type="button" className="secondary" onClick={() => { close(); void signOut(firebaseClient().auth); }}><LogOut size={20}/>この端末からログアウト</button>
        <button type="button" className="secondary" onClick={close}>閉じる（この画面に戻る）</button>
      </div>
    </Dialog>
  </KeypadProvider>;
}
