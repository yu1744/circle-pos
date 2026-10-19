"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { setCurrentStaffId, useCurrentStaff, useStaffList } from "@/hooks/use-staff";
import { useOnline } from "@/hooks/use-live";
import { post } from "./session";
import type { Staff } from "@/types/order";

/** お金を扱う画面の上に置く担当者の選択欄。未選択の間は会計などの操作を止める。 */
export function StaffBar() {
  const { staff, list } = useCurrentStaff();
  const active = list.data.filter(s => s.active);
  return <div className={`staff-bar ${staff ? "" : "unselected"}`}>
    <UserRound size={20}/>
    <label>担当者<select value={staff?.id ?? ""} onChange={e => setCurrentStaffId(e.target.value)}>
      <option value="">選択してください</option>
      {active.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select></label>
    {!staff && <span>{list.loading ? "担当者を読み込んでいます…" : active.length ? "担当者を選ぶと、会計やレジ操作ができます。" : <>担当者が登録されていません。<Link href="/staff">担当者管理</Link>で登録してください。</>}</span>}
    {list.error && <span role="alert">{list.error}</span>}
  </div>;
}

export function StaffManager() {
  const list = useStaffList();
  const online = useOnline();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const guard = useRef(false);
  async function save(id: string, data: Pick<Staff, "name" | "active" | "sortOrder">) {
    if (guard.current) return false;
    guard.current = true; setBusy(true); setError("");
    try { await post(`/api/staff/${id}`, data); return true; }
    catch (e) { setError((e as Error).message); return false; }
    finally { guard.current = false; setBusy(false); }
  }
  const nextOrder = list.data.reduce((max, s) => Math.max(max, s.sortOrder), 0) + 1;
  return <>
    <nav className="management-nav"><Link href="/cashier">受付・会計</Link><Link href="/register">レジ点検・精算へ</Link></nav>
    <p className="notice">会計・取消・キャンセル・レジ開け・入出金・点検・精算は、選択中の担当者の名前で記録されます。辞めた担当者は削除せず「無効にする」と、過去の記録の名前が残ります。</p>
    {error && <p className="alert" role="alert">{error}</p>}
    <div className="management-layout">
      <form className="management-panel management-form" onSubmit={async e => { e.preventDefault(); if (await save(crypto.randomUUID(), { name: name.trim(), active: true, sortOrder: nextOrder })) setName(""); }}>
        <h2>担当者を登録</h2>
        <label>名前<input value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="例：山田"/></label>
        <button disabled={!online || busy || !name.trim()}>{busy ? "登録中…" : "登録する"}</button>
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
function StaffRow({ staff, disabled, onSave }: { staff: Staff; disabled: boolean; onSave: (data: Pick<Staff, "name" | "active" | "sortOrder">) => Promise<boolean> }) {
  const [name, setName] = useState(staff.name);
  const changed = name.trim() !== staff.name;
  return <div className={`staff-row ${staff.active ? "" : "inactive"}`}>
    <input aria-label="担当者名" value={name} maxLength={40} onChange={e => setName(e.target.value)}/>
    <button type="button" className="secondary" disabled={disabled || !changed || !name.trim()} onClick={() => onSave({ name: name.trim(), active: staff.active, sortOrder: staff.sortOrder })}>名前を保存</button>
    <button type="button" className="secondary" disabled={disabled} onClick={() => onSave({ name: staff.name, active: !staff.active, sortOrder: staff.sortOrder })}>{staff.active ? "無効にする" : "有効に戻す"}</button>
  </div>;
}
