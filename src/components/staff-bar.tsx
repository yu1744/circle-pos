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

/** お金を扱う画面の上に置く担当者欄。IDとパスで切り替える。未選択の間は会計などの操作を止める。 */
export function StaffBar() {
  const { staff, isManager, list } = useCurrentStaff();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(""); const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const guard = useRef(false);
  async function signIn() {
    if (guard.current) return;
    guard.current = true; setBusy(true); setError("");
    try {
      const previous = staff;
      setCurrentStaff(await post<CurrentStaff>("/api/staff/sign-in", { code, pin }));
      if (previous) void post("/api/staff/sign-out", { staffToken: previous.token }).catch(() => undefined);
      setOpen(false);
    } catch (e) { setError((e as Error).message); setPin(""); }
    finally { guard.current = false; setBusy(false); }
  }
  function signOut() {
    if (staff) void post("/api/staff/sign-out", { staffToken: staff.token }).catch(() => undefined);
    setCurrentStaff(null);
  }
  const noStaff = !list.loading && !list.data.some(s => s.active && s.hasPin);
  return <div className={`staff-bar ${staff ? "" : "unselected"}`}>
    <UserRound size={20}/>
    <span className="staff-bar-name">担当者：<b>{staff ? staff.staffName : "未設定"}</b>{isManager && <span className="manager-badge">責任者</span>}</span>
    <button type="button" className={staff ? "secondary" : ""} disabled={!online} onClick={() => { setCode(""); setPin(""); setError(""); setOpen(true); }}>{staff ? "担当者を切り替える" : "IDとパスを入力"}</button>
    {staff && <button type="button" className="secondary" onClick={signOut}>担当を外れる</button>}
    {!staff && <span>{noStaff ? <>担当者が登録されていません。<Link href="/staff">担当者管理</Link>で登録してください。</> : "担当者のIDとパスを入力すると、会計やレジ操作ができます。"}</span>}
    {list.error && <span role="alert">{list.error}</span>}
    <ConfirmDialog open={open} title="担当者の切り替え" confirmLabel="切り替える" cancelLabel="やめる" busy={busy}
      confirmDisabled={!staffCodeSchema.safeParse(code).success || !staffPinSchema.safeParse(pin).success}
      onCancel={() => setOpen(false)} onConfirm={signIn}>
      <form className="staff-sign-in" onSubmit={e => { e.preventDefault(); if (staffCodeSchema.safeParse(code).success && staffPinSchema.safeParse(pin).success) void signIn(); }}>
        <label className="modal-field">ID<NumericInput label="ID" kind="code" value={code} onChange={setCode} autoFocus/></label>
        <label className="modal-field">パス<NumericInput label="パス" kind="code" value={pin} onChange={setPin} password/></label>
        <Keypad/>
        <button type="submit" hidden/>
      </form>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
  </div>;
}
