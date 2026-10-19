"use client";
import { useRef, useState } from "react";
import { useCurrentStaff } from "@/hooks/use-staff";
import { useOnline } from "@/hooks/use-live";
import { staffCodeSchema, staffPinSchema } from "@/lib/staff/domain";
import { post } from "./session";
import { CashierNav } from "./section-nav";
import { Keypad, NumericInput, useKeypadEnabled } from "./keypad";
import type { Staff } from "@/types/order";


type Input = { name: string; code: string; pin: string; active: boolean; manager: boolean; sortOrder: number };
export function StaffManager() {
  const { staff: current, isManager, list } = useCurrentStaff();
  // 責任者がまだいないときは、最初の1人を誰でも登録できる（その人が責任者になる）。
  const noManager = !list.loading && !list.data.some(s => s.manager && s.active);
  const canEdit = isManager || noManager;
  const online = useOnline();
  const [form, setForm] = useState({ name: "", code: "", pin: "", manager: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const guard = useRef(false);
  async function save(id: string, data: Input) {
    if (guard.current) return false;
    guard.current = true; setBusy(true); setError(""); setMessage("");
    try { await post(`/api/staff/${id}`, { ...data, staffToken: current?.token }); setMessage(`「${data.name}」を保存しました。`); return true; }
    catch (e) { setError((e as Error).message); return false; }
    finally { guard.current = false; setBusy(false); }
  }
  const nextOrder = list.data.reduce((max, s) => Math.max(max, s.sortOrder), 0) + 1;
  const validNew = form.name.trim() && staffCodeSchema.safeParse(form.code).success && staffPinSchema.safeParse(form.pin).success;
  // テンキーは本文の下ではなく右の列に置く（下に積むと画面がスクロールしてしまう）。
  const keypad = useKeypadEnabled();
  return <div className={keypad ? "keypad-layout" : ""}><div className="keypad-layout-main">
    <CashierNav/>
    {!canEdit && !list.loading && <p className="alert" role="status">担当者の登録・変更は責任者だけができます。画面上部で責任者のIDとパスを入力してください。</p>}
    {noManager && <p className="alert" role="status">責任者がまだいません。最初に登録する担当者は責任者になります。</p>}
    <p className="notice">担当者は、受付・会計とレジ点検・精算の画面上部でIDとパスを入力して切り替えます。会計・取消・キャンセル・レジ開け・入出金・点検・精算は、切り替え中の担当者の名前で記録されます。辞めた担当者は削除せず「無効にする」と、過去の記録の名前が残ります。</p>
    {error && <p className="alert" role="alert">{error}</p>}
    {message && <p className="success-message" role="status">{message}</p>}
    <div className="management-layout">
      <section className="management-panel">
        <h2>登録済みの担当者（{list.data.length}人）</h2>
        {list.error && <p className="alert" role="alert">{list.error}</p>}
        {!list.loading && !list.data.length && <p className="empty">まだ登録されていません。</p>}
        <div className="staff-list">{list.data.map(s => <StaffRow key={s.id} staff={s} disabled={!online || busy || !canEdit} onSave={data => save(s.id, data)}/>)}</div>
      </section>
      <form className="management-panel management-form" onSubmit={async e => { e.preventDefault(); if (validNew && await save(crypto.randomUUID(), { name: form.name.trim(), code: form.code, pin: form.pin, active: true, manager: form.manager || noManager, sortOrder: nextOrder })) setForm({ name: "", code: "", pin: "", manager: false }); }}>
        <h2>担当者を登録</h2>
        <label>名前<input value={form.name} maxLength={40} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例：山田"/></label>
        <label>ID（数字1〜8桁）<NumericInput label="新しい担当者のID" kind="code" value={form.code} onChange={code => setForm({ ...form, code })} placeholder="例：0001"/></label>
        <label>パス（数字4〜8桁）<NumericInput label="新しい担当者のパス" kind="code" password value={form.pin} onChange={pin => setForm({ ...form, pin })}/></label>
        <label className="checkbox"><input type="checkbox" checked={form.manager || noManager} disabled={noManager} onChange={e => setForm({ ...form, manager: e.target.checked })}/>責任者（会計の取消・入出金・精算・担当者管理ができる）</label>
        <button disabled={!online || busy || !validNew || !canEdit}>{busy ? "登録中…" : "登録する"}</button>
      </form>
    </div>
  </div>{keypad && <aside className="keypad-dock"><Keypad/></aside>}</div>;
}
function StaffRow({ staff, disabled, onSave }: { staff: Staff; disabled: boolean; onSave: (data: Input) => Promise<boolean> }) {
  const [name, setName] = useState(staff.name);
  const [code, setCode] = useState(staff.code ?? "");
  const [pin, setPin] = useState("");
  const [manager, setManager] = useState(Boolean(staff.manager));
  const changed = name.trim() !== staff.name || code !== (staff.code ?? "") || pin !== "" || manager !== Boolean(staff.manager);
  const valid = name.trim() && staffCodeSchema.safeParse(code).success && (pin === "" ? staff.hasPin : staffPinSchema.safeParse(pin).success);
  return <div className={`staff-row ${staff.active ? "" : "inactive"}`}>
    <label>名前{staff.manager && <span className="manager-badge">責任者</span>}<input value={name} maxLength={40} onChange={e => setName(e.target.value)} disabled={disabled}/></label>
    <label>ID<NumericInput label={`${staff.name}のID`} kind="code" value={code} onChange={setCode}/></label>
    <label>パス{staff.hasPin ? "（変更時のみ）" : "（未設定）"}<NumericInput label={`${staff.name}のパス`} kind="code" password value={pin} onChange={setPin} placeholder={staff.hasPin ? "変更しない" : "数字4〜8桁"}/></label>
    <label className="checkbox"><input type="checkbox" checked={manager} disabled={disabled} onChange={e => setManager(e.target.checked)}/>責任者</label>
    <div className="staff-row-actions">
      <button type="button" className="secondary" disabled={disabled || !changed || !valid} onClick={async () => { if (await onSave({ name: name.trim(), code, pin, active: staff.active, manager, sortOrder: staff.sortOrder })) setPin(""); }}>保存</button>
      <button type="button" className="secondary" disabled={disabled || !staff.code || !staff.hasPin} onClick={() => onSave({ name: staff.name, code: staff.code, pin: "", active: !staff.active, manager: Boolean(staff.manager), sortOrder: staff.sortOrder })}>{staff.active ? "無効にする" : "有効に戻す"}</button>
    </div>
  </div>;
}
