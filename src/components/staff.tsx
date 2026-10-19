"use client";
import { useRef, useState } from "react";
import { useStaffList } from "@/hooks/use-staff";
import { useOnline } from "@/hooks/use-live";
import { staffCodeSchema, staffPinSchema } from "@/lib/staff/domain";
import { post } from "./session";
import { CashierNav } from "./section-nav";
import type { Staff } from "@/types/order";

const digits = (value: string) => value.replace(/\D/g, "").slice(0, 8);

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
    <CashierNav/>
    <p className="notice">担当者は、受付・会計とレジ点検・精算の画面上部でIDとパスを入力して切り替えます。会計・取消・キャンセル・レジ開け・入出金・点検・精算は、切り替え中の担当者の名前で記録されます。辞めた担当者は削除せず「無効にする」と、過去の記録の名前が残ります。</p>
    {error && <p className="alert" role="alert">{error}</p>}
    {message && <p className="success-message" role="status">{message}</p>}
    <div className="management-layout">
      <section className="management-panel">
        <h2>登録済みの担当者（{list.data.length}人）</h2>
        {list.error && <p className="alert" role="alert">{list.error}</p>}
        {!list.loading && !list.data.length && <p className="empty">まだ登録されていません。</p>}
        <div className="staff-list">{list.data.map(s => <StaffRow key={s.id} staff={s} disabled={!online || busy} onSave={data => save(s.id, data)}/>)}</div>
      </section>
      <form className="management-panel management-form" onSubmit={async e => { e.preventDefault(); if (validNew && await save(crypto.randomUUID(), { name: form.name.trim(), code: form.code, pin: form.pin, active: true, sortOrder: nextOrder })) setForm({ name: "", code: "", pin: "" }); }}>
        <h2>担当者を登録</h2>
        <label>名前<input value={form.name} maxLength={40} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例：山田"/></label>
        <label>ID（数字1〜8桁）<input inputMode="numeric" autoComplete="off" value={form.code} onChange={e => setForm({ ...form, code: digits(e.target.value) })} placeholder="例：01"/></label>
        <label>パス（数字4〜8桁）<input type="password" inputMode="numeric" autoComplete="new-password" value={form.pin} onChange={e => setForm({ ...form, pin: digits(e.target.value) })}/></label>
        <button disabled={!online || busy || !validNew}>{busy ? "登録中…" : "登録する"}</button>
      </form>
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
