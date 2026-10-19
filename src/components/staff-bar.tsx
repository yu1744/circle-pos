"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { setCurrentStaff, useCurrentStaff, type CurrentStaff } from "@/hooks/use-staff";
import { useOnline } from "@/hooks/use-live";
import { staffCodeSchema, staffPinSchema } from "@/lib/staff/domain";
import { post } from "./session";
import { ConfirmDialog } from "./ui";
import { Keypad, NumericInput } from "./keypad";

type SignIn = CurrentStaff | { pinChangeRequired: true };

/**
 * お金を扱う画面の上に置く担当者欄。IDとパスで切り替える。
 * required のときは、担当者を設定するまで切り替えのダイアログを閉じられないようにして、画面を操作させない。
 */
export function StaffBar({ required = true }: { required?: boolean }) {
  const { staff, isManager, list } = useCurrentStaff();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(""); const [pin, setPin] = useState("");
  // 初回のパス変更が必要な担当者は、新しいパスを2回入れてもらう。
  const [changing, setChanging] = useState(false);
  const [newPin, setNewPin] = useState(""); const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const guard = useRef(false);
  const locked = required && !staff && !list.loading;
  const reset = () => { setCode(""); setPin(""); setNewPin(""); setConfirmPin(""); setChanging(false); setError(""); };
  async function signIn() {
    if (guard.current) return;
    if (changing && newPin !== confirmPin) { setError("新しいパスが一致しません。"); return; }
    guard.current = true; setBusy(true); setError("");
    try {
      const previous = staff;
      const result = await post<SignIn>("/api/staff/sign-in", changing ? { code, pin, newPin } : { code, pin });
      if ("pinChangeRequired" in result) { setChanging(true); return; }
      setCurrentStaff(result);
      if (previous) void post("/api/staff/sign-out", { staffToken: previous.token }).catch(() => undefined);
      setOpen(false); reset();
    } catch (e) { setError((e as Error).message); if (!changing) setPin(""); }
    finally { guard.current = false; setBusy(false); }
  }
  function signOut() {
    if (staff) void post("/api/staff/sign-out", { staffToken: staff.token }).catch(() => undefined);
    setCurrentStaff(null);
  }
  const noStaff = !list.loading && !list.data.some(s => s.active && s.hasPin);
  const valid = staffCodeSchema.safeParse(code).success && staffPinSchema.safeParse(pin).success && (!changing || (staffPinSchema.safeParse(newPin).success && staffPinSchema.safeParse(confirmPin).success));
  return <div className={`staff-bar ${staff ? "" : "unselected"}`}>
    <UserRound size={20}/>
    <span className="staff-bar-name">担当者：<b>{staff ? staff.staffName : "未設定"}</b>{isManager && <span className="manager-badge">責任者</span>}</span>
    <button type="button" className={staff ? "secondary" : ""} disabled={!online} onClick={() => { reset(); setOpen(true); }}>{staff ? "担当者を切り替える" : "IDとパスを入力"}</button>
    {staff && <button type="button" className="secondary" onClick={signOut}>担当を外れる</button>}
    {!staff && !required && <span>担当者のIDとパスを入力すると、会計やレジ操作ができます。</span>}
    {list.error && <span role="alert">{list.error}</span>}
    <ConfirmDialog open={open || locked} title={changing ? "新しいパスを設定してください" : "担当者のIDとパスを入力してください"} confirmLabel={changing ? "パスを変更して切り替える" : "切り替える"}
      hideCancel={locked} busy={busy} confirmDisabled={!valid || !online}
      onCancel={() => { if (!locked) { setOpen(false); reset(); } }} onConfirm={signIn}>
      {locked && <p>この画面は、担当者を設定してから操作できます。</p>}
      {locked && noStaff && <p>担当者が登録されていません。<Link href="/staff">担当者管理</Link>で最初の担当者を登録してください。</p>}
      <form className="staff-sign-in" onSubmit={e => { e.preventDefault(); if (valid) void signIn(); }}>
        {changing ? <>
          <p>初期パスのままでは使えません。新しいパスを決めて、2回入力してください。</p>
          <label className="modal-field">新しいパス<NumericInput label="新しいパス" kind="code" value={newPin} onChange={setNewPin} password autoFocus/></label>
          <label className="modal-field">新しいパス（確認）<NumericInput label="新しいパス（確認）" kind="code" value={confirmPin} onChange={setConfirmPin} password/></label>
        </> : <>
          <label className="modal-field">ID<NumericInput label="ID" kind="code" value={code} onChange={setCode} autoFocus/></label>
          <label className="modal-field">パス<NumericInput label="パス" kind="code" value={pin} onChange={setPin} password/></label>
        </>}
        <Keypad/>
        <button type="submit" hidden/>
      </form>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
  </div>;
}
