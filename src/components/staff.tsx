"use client";
import { useRef, useState } from "react";
import { useCurrentStaff } from "@/hooks/use-staff";
import { useOnline } from "@/hooks/use-live";
import { staffCodeSchema, staffPinSchema, weakPin } from "@/lib/staff/domain";
import { post, useSession } from "./session";
import { ConfirmDialog } from "./ui";
import { CashierNav } from "./section-nav";
import { Keypad, NumericInput, useKeypadEnabled } from "./keypad";
import type { Staff } from "@/types/order";


type Input = { name: string; code: string; pin: string; currentPin?: string; active: boolean; manager: boolean; sortOrder: number };
export function StaffManager() {
  const { staff: current, isManager, list } = useCurrentStaff();
  // 責任者がまだいないときは、最初の1人を誰でも登録できる（その人が責任者になる）。
  const noManager = !list.loading && !list.data.some(s => s.manager && s.active);
  // admin アカウントは、責任者のパスを忘れて締め出されたときの復旧用に、切り替えなしで編集できる。
  const isAdmin = useSession().role === "admin";
  const canEdit = isManager || noManager || isAdmin;
  const managerNames = list.data.filter(s => s.manager && s.active).map(s => `${s.name}（ID ${s.code}）`).join("・");
  const online = useOnline();
  const [form, setForm] = useState({ name: "", code: "", pin: "", manager: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const guard = useRef(false);
  /** 成功なら null、失敗ならエラー文を返す。行ごとの操作はその行の下にエラーを出す。 */
  async function request(path: string, data: object, method: "POST" | "DELETE" = "POST", done = "") {
    if (guard.current) return "ほかの操作を処理中です。";
    guard.current = true; setBusy(true); setError(""); setMessage("");
    try { await post(path, { ...data, staffToken: current?.token }, method); if (done) setMessage(done); return null; }
    catch (e) { return (e as Error).message; }
    finally { guard.current = false; setBusy(false); }
  }
  const save = (id: string, data: Input) => request(`/api/staff/${id}`, data, "POST", `「${data.name}」を保存しました。`);
  const remove = (staff: Staff) => request(`/api/staff/${staff.id}`, {}, "DELETE", `「${staff.name}」を削除しました。`);
  const nextOrder = list.data.reduce((max, s) => Math.max(max, s.sortOrder), 0) + 1;
  const weakNew = (form.manager || noManager) && staffPinSchema.safeParse(form.pin).success && weakPin(form.pin);
  const validNew = form.name.trim() && staffCodeSchema.safeParse(form.code).success && staffPinSchema.safeParse(form.pin).success && !weakNew;
  // テンキーは本文の下ではなく右の列に置く（下に積むと画面がスクロールしてしまう）。
  const keypad = useKeypadEnabled();
  return <div className={keypad ? "keypad-layout" : ""}><div className="keypad-layout-main">
    {/* 最初の登録（責任者がいない）と admin での復旧は、担当者なしで操作できるようにする。 */}
    <CashierNav staffRequired={!noManager && !isAdmin}/>
    {!canEdit && !list.loading && <p className="alert" role="status">担当者の登録・変更は責任者だけができます。画面上部の「IDとパスを入力」で、責任者 {managerNames} のIDとパスに切り替えてください。責任者のパスが分からないときは、admin アカウントでログインすると切り替えなしで変更できます。</p>}
    {isAdmin && !isManager && !noManager && <p className="notice">admin アカウントでログインしているため、責任者に切り替えなくても担当者を変更できます。</p>}
    {noManager && <p className="alert" role="status">責任者がまだいません。最初に登録する担当者は責任者になります。</p>}
    <p className="notice">担当者は、受付・会計とレジ点検・精算の画面上部でIDとパスを入力して切り替えます。会計・取消・キャンセル・レジ開け・入出金・点検・精算は、切り替え中の担当者の名前で記録されます。担当者を削除・無効にしても、過去の記録の名前は残ります。パスの変更には今のパスが必要です。</p>
    {error && <p className="alert" role="alert">{error}</p>}
    {message && <p className="success-message" role="status">{message}</p>}
    <div className="management-layout">
      <section className="management-panel">
        <h2>登録済みの担当者（{list.data.length}人）</h2>
        {list.error && <p className="alert" role="alert">{list.error}</p>}
        {!list.loading && !list.data.length && <p className="empty">まだ登録されていません。</p>}
        <div className="staff-list">{list.data.map(s => <StaffRow key={s.id} staff={s} disabled={!online || busy || !canEdit} onSave={data => save(s.id, data)} onDelete={() => remove(s)}/>)}</div>
      </section>
      <form className="management-panel management-form" onSubmit={async e => { e.preventDefault(); if (!validNew) return; const failed = await save(crypto.randomUUID(), { name: form.name.trim(), code: form.code, pin: form.pin, active: true, manager: form.manager || noManager, sortOrder: nextOrder }); if (failed) setError(failed); else setForm({ name: "", code: "", pin: "", manager: false }); }}>
        <h2>担当者を登録</h2>
        <label>名前<input value={form.name} maxLength={40} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例：山田"/></label>
        <label>ID（数字1〜8桁）<NumericInput label="新しい担当者のID" kind="code" value={form.code} onChange={code => setForm({ ...form, code })} placeholder="例：0001"/></label>
        <label>パス（数字4〜8桁）<NumericInput label="新しい担当者のパス" kind="code" password value={form.pin} onChange={pin => setForm({ ...form, pin })}/></label>
        <label className="checkbox"><input type="checkbox" checked={form.manager || noManager} disabled={noManager} onChange={e => setForm({ ...form, manager: e.target.checked })}/>責任者（会計の取消・入出金・精算・担当者管理ができる）</label>
        {weakNew && <p className="button-reason">責任者のパスに、同じ数字の繰り返しや連番（0000・1234など）は使えません。</p>}
        <button disabled={!online || busy || !validNew || !canEdit}>{busy ? "登録中…" : "登録する"}</button>
      </form>
    </div>
  </div>{keypad && <aside className="keypad-dock"><Keypad/></aside>}</div>;
}
function StaffRow({ staff, disabled, onSave, onDelete }: { staff: Staff; disabled: boolean; onSave: (data: Input) => Promise<string | null>; onDelete: () => Promise<string | null> }) {
  const [name, setName] = useState(staff.name);
  const [code, setCode] = useState(staff.code ?? "");
  const [pin, setPin] = useState(""); const [currentPin, setCurrentPin] = useState("");
  const [manager, setManager] = useState(Boolean(staff.manager));
  const [error, setError] = useState(""); const [deleting, setDeleting] = useState(false);
  // 登録済みのパスを変えるときだけ、今のパスを入れてもらう。
  const needsCurrent = pin !== "" && Boolean(staff.hasPin);
  const changed = name.trim() !== staff.name || code !== (staff.code ?? "") || pin !== "" || manager !== Boolean(staff.manager);
  const valid = name.trim() && staffCodeSchema.safeParse(code).success && (pin === "" ? staff.hasPin : staffPinSchema.safeParse(pin).success) && (!needsCurrent || staffPinSchema.safeParse(currentPin).success);
  const base = { name: staff.name, code: staff.code, pin: "", active: staff.active, manager: Boolean(staff.manager), sortOrder: staff.sortOrder };
  async function run(action: () => Promise<string | null>) { setError(""); const failed = await action(); if (failed) setError(failed); return !failed; }
  return <div className={`staff-row ${staff.active ? "" : "inactive"}`}>
    <label>名前{staff.manager && <span className="manager-badge">責任者</span>}{!staff.active && <span className="inactive-badge">無効</span>}<input value={name} maxLength={40} onChange={e => setName(e.target.value)} disabled={disabled}/></label>
    <label>ID<NumericInput label={`${staff.name}のID`} kind="code" value={code} onChange={setCode}/></label>
    <label>{staff.hasPin ? "新しいパス（変更時のみ）" : "パス（未設定）"}<NumericInput label={`${staff.name}の新しいパス`} kind="code" password value={pin} onChange={setPin} placeholder={staff.hasPin ? "変更しない" : "数字4〜8桁"}/></label>
    {needsCurrent ? <label>今のパス<NumericInput label={`${staff.name}の今のパス`} kind="code" password value={currentPin} onChange={setCurrentPin}/></label> : <span/>}
    <label className="checkbox"><input type="checkbox" checked={manager} disabled={disabled} onChange={e => setManager(e.target.checked)}/>責任者</label>
    <div className="staff-row-actions">
      <button type="button" className="secondary" disabled={disabled || !changed || !valid} onClick={() => run(() => onSave({ name: name.trim(), code, pin, currentPin: needsCurrent ? currentPin : "", active: staff.active, manager, sortOrder: staff.sortOrder })).then(ok => { if (ok) { setPin(""); setCurrentPin(""); } })}>保存</button>
      <button type="button" className="secondary" disabled={disabled || !staff.code} title={staff.code ? undefined : "先にIDとパスを設定してください"} onClick={() => run(() => onSave({ ...base, active: !staff.active }))}>{staff.active ? "無効にする" : "有効に戻す"}</button>
      <button type="button" className="secondary danger" disabled={disabled} onClick={() => { setError(""); setDeleting(true); }}>削除</button>
    </div>
    {!staff.code && <p className="staff-row-note">IDとパスが未設定です。設定して「保存」すると、切り替えに使えるようになります。</p>}
    {error && <p className="alert staff-row-note" role="alert">{error}</p>}
    <ConfirmDialog open={deleting} title={`「${staff.name}」を削除しますか？`} confirmLabel="削除する" busy={disabled && deleting}
      onCancel={() => setDeleting(false)}
      onConfirm={async () => { const ok = await run(onDelete); if (ok) setDeleting(false); }}>
      <p>削除するとこの担当者のIDとパスでは切り替えできなくなります。過去の会計やレジの記録に残っている名前は消えません。</p>
      <p>一時的に使わないだけなら「無効にする」を使ってください。</p>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
  </div>;
}
