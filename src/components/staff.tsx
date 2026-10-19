"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { setCurrentStaff, useCurrentStaff, useStaffList, type CurrentStaff } from "@/hooks/use-staff";
import { useOnline } from "@/hooks/use-live";
import { staffCodeSchema, staffPinSchema } from "@/lib/staff/domain";
import { post } from "./session";
import { ConfirmDialog } from "./ui";
import type { Staff } from "@/types/order";

const digits = (value: string) => value.replace(/\D/g, "").slice(0, 8);

/** お金を扱う画面の上に置く担当者欄。IDとパスで切り替える。未選択の間は会計などの操作を止める。 */
export function StaffBar() {
  const { staff, list } = useCurrentStaff();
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
    <span className="staff-bar-name">担当者：<b>{staff ? staff.staffName : "未設定"}</b></span>
    <button type="button" className={staff ? "secondary" : ""} disabled={!online} onClick={() => { setCode(""); setPin(""); setError(""); setOpen(true); }}>{staff ? "担当者を切り替える" : "IDとパスを入力"}</button>
    {staff && <button type="button" className="secondary" onClick={signOut}>担当を外れる</button>}
    {!staff && <span>{noStaff ? <>担当者が登録されていません。<Link href="/staff">担当者管理</Link>で登録してください。</> : "担当者のIDとパスを入力すると、会計やレジ操作ができます。"}</span>}
    {list.error && <span role="alert">{list.error}</span>}
    <ConfirmDialog open={open} title="担当者の切り替え" confirmLabel="切り替える" cancelLabel="やめる" busy={busy}
      confirmDisabled={!staffCodeSchema.safeParse(code).success || !staffPinSchema.safeParse(pin).success}
      onCancel={() => setOpen(false)} onConfirm={signIn}>
      <form className="staff-sign-in" onSubmit={e => { e.preventDefault(); if (staffCodeSchema.safeParse(code).success && staffPinSchema.safeParse(pin).success) void signIn(); }}>
        <label className="modal-field">ID<input inputMode="numeric" autoComplete="off" value={code} onChange={e => setCode(digits(e.target.value))} autoFocus/></label>
        <label className="modal-field">パス<input type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={e => setPin(digits(e.target.value))}/></label>
        <button type="submit" hidden/>
      </form>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
  </div>;
}

type Input = { name: string; code: string; pin: string; active: boolean; sortOrder: number };
export function StaffManager() {
  const list = useStaffList();
  const online = useOnline();
  const [form, setForm] = useState({ name: "", code: "", pin: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const guard = useRef(false);
  async function save(id: string, data: Input) {
    if (guard.current) return false;
    guard.current = true; setBusy(true); setError(""); setMessage("");
    try { await post(`/api/staff/${id}`, data); setMessage(`「${data.name}」を保存しました。`); return true; }
    catch (e) { setError((e as Error).message); return false; }
    finally { guard.current = false; setBusy(false); }
  }
  const nextOrder = list.data.reduce((max, s) => Math.max(max, s.sortOrder), 0) + 1;
  const validNew = form.name.trim() && staffCodeSchema.safeParse(form.code).success && staffPinSchema.safeParse(form.pin).success;
  return <>
    <nav className="management-nav"><Link href="/cashier">受付・会計</Link><Link href="/register">レジ点検・精算へ</Link></nav>
    <p className="notice">担当者は、受付・会計とレジ点検・精算の画面上部でIDとパスを入力して切り替えます。会計・取消・キャンセル・レジ開け・入出金・点検・精算は、切り替え中の担当者の名前で記録されます。辞めた担当者は削除せず「無効にする」と、過去の記録の名前が残ります。</p>
    {error && <p className="alert" role="alert">{error}</p>}
    {message && <p className="success-message" role="status">{message}</p>}
    <div className="management-layout">
      <form className="management-panel management-form" onSubmit={async e => { e.preventDefault(); if (validNew && await save(crypto.randomUUID(), { name: form.name.trim(), code: form.code, pin: form.pin, active: true, sortOrder: nextOrder })) setForm({ name: "", code: "", pin: "" }); }}>
        <h2>担当者を登録</h2>
        <label>名前<input value={form.name} maxLength={40} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例：山田"/></label>
        <label>ID（数字1〜8桁）<input inputMode="numeric" autoComplete="off" value={form.code} onChange={e => setForm({ ...form, code: digits(e.target.value) })} placeholder="例：01"/></label>
        <label>パス（数字4〜8桁）<input type="password" inputMode="numeric" autoComplete="new-password" value={form.pin} onChange={e => setForm({ ...form, pin: digits(e.target.value) })}/></label>
        <button disabled={!online || busy || !validNew}>{busy ? "登録中…" : "登録する"}</button>
      </form>
      <section className="management-panel">
        <h2>登録済みの担当者（{list.data.length}人）</h2>
        {list.error && <p className="alert" role="alert">{list.error}</p>}
        {!list.loading && !list.data.length && <p className="empty">まだ登録されていません。</p>}
        <div className="staff-list">{list.data.map(s => <StaffRow key={s.id} staff={s} disabled={!online || busy} onSave={data => save(s.id, data)}/>)}</div>
      </section>
    </div>
  </>;
}
function StaffRow({ staff, disabled, onSave }: { staff: Staff; disabled: boolean; onSave: (data: Input) => Promise<boolean> }) {
  const [name, setName] = useState(staff.name);
  const [code, setCode] = useState(staff.code ?? "");
  const [pin, setPin] = useState("");
  const changed = name.trim() !== staff.name || code !== (staff.code ?? "") || pin !== "";
  const valid = name.trim() && staffCodeSchema.safeParse(code).success && (pin === "" ? staff.hasPin : staffPinSchema.safeParse(pin).success);
  return <div className={`staff-row ${staff.active ? "" : "inactive"}`}>
    <label>名前<input value={name} maxLength={40} onChange={e => setName(e.target.value)}/></label>
    <label>ID<input inputMode="numeric" autoComplete="off" value={code} onChange={e => setCode(digits(e.target.value))}/></label>
    <label>パス{staff.hasPin ? "（変更時のみ）" : "（未設定）"}<input type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={e => setPin(digits(e.target.value))} placeholder={staff.hasPin ? "変更しない" : "数字4〜8桁"}/></label>
    <div className="staff-row-actions">
      <button type="button" className="secondary" disabled={disabled || !changed || !valid} onClick={async () => { if (await onSave({ name: name.trim(), code, pin, active: staff.active, sortOrder: staff.sortOrder })) setPin(""); }}>保存</button>
      <button type="button" className="secondary" disabled={disabled || !staff.code || !staff.hasPin} onClick={() => onSave({ name: staff.name, code: staff.code, pin: "", active: !staff.active, sortOrder: staff.sortOrder })}>{staff.active ? "無効にする" : "有効に戻す"}</button>
    </div>
  </div>;
}
