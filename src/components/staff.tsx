"use client";
import { useRef, useState } from "react";
import { usePermissions } from "@/hooks/use-permissions";
import { useDeviceSettings, usePrinterStatus } from "@/hooks/use-printer";
import { printerState } from "@/lib/printer/epson";
import { useOnline } from "@/hooks/use-live";
import { staffCodeSchema, staffPinSchema, weakPin } from "@/lib/staff/domain";
import { post, useSession } from "./session";
import { ConfirmDialog } from "./ui";
import { CashierNav } from "./section-nav";
import { Keypad, NumericInput, useKeypadEnabled } from "./keypad";
import { Pager } from "./pager";
import { usePaging } from "@/hooks/use-paging";

/** 一覧の1行の高さ。ページ送りの件数計算とCSSで同じ値を使う。 */
const STAFF_ROW_HEIGHT = 120;
import type { Staff } from "@/types/order";
import { Toast } from "./toast";
import { StaffBadgePreview } from "./staff-badge-preview";
import { useStoreSettings } from "@/hooks/use-store";
import { InfoButton } from "./manual-dialog";

type Input = { name: string; code: string; pin: string; active: boolean; manager: boolean; sortOrder: number };
const WEAK = "責任者のパスに、同じ数字の繰り返しや連番（0000・1234など）は使えません。";

/**
 * 担当者の登録・変更は責任者だけができる（責任者がまだいないときの最初の登録を除く）。
 * 責任者でない担当者のことは、権限タブで担当者にも開けられる。責任者にかかわること（責任者の行・責任者の印）は、サーバーと同じくいつも責任者だけ。
 * 一覧は表示とボタンだけにし、変更はモーダルの中で行う。責任者は誰のパスでも上書きできる。
 */
export function StaffManager() {
  const { staff: current, isManager, list, can } = usePermissions();
  // 責任者がまだいないときは、最初の1人は運営用adminだけが登録できる（その人が責任者になる）。
  const noManager = !list.loading && !list.data.some(s => s.manager && s.active);
  const { role } = useSession();
  const bootstrap = noManager && role === "admin";
  const canEdit = noManager ? bootstrap : can("staffManage");
  const canSetManager = noManager ? bootstrap : isManager;
  const canEditRow = (s: Staff) => s.manager ? canSetManager : canEdit;
  const managerNames = list.data.filter(s => s.manager && s.active).map(s => `${s.name}（ID ${s.code}）`).join("・");
  const online = useOnline();
  const [form, setForm] = useState({ name: "", code: "", pin: "", manager: false, badge: true });
  // 担当者カード（名札）の見本の表に、店名を出す。
  const storeName = useStoreSettings().name;
  // 担当者カード（QR）は印刷でしか渡さないので、レシートプリンタが使えて、責任者が切り替えているときだけ発行できる。
  const devices = useDeviceSettings(); const printers = usePrinterStatus();
  const printer = devices.printer && printerState(printers, devices.printer, Date.now()) === "ok";
  const badgeReason = !printer ? "レシートプリンタが使えないため、担当者カードを印刷できません。プリンタが使えるようになったら、一覧の「カード発行」で発行できます。"
    : !canEdit ? "担当者カードは責任者が発行します。責任者に切り替えたあと、一覧の「カード発行」で発行できます。" : "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const guard = useRef(false);
  /** 成功なら null、失敗ならエラー文を返す。モーダル内の操作はそのモーダルにエラーを出す。 */
  async function request(path: string, data: object, method: "POST" | "DELETE" = "POST", done = "") {
    if (guard.current) return "ほかの操作を処理中です。";
    guard.current = true; setBusy(true); setError(""); setMessage("");
    try { await post(path, { ...data, staffToken: current?.token }, method); if (done) setMessage(done); return null; }
    catch (e) { return (e as Error).message; }
    finally { guard.current = false; setBusy(false); }
  }
  const save = (id: string, data: Input, done: string) => request(`/api/staff/${id}`, data, "POST", done);
  const issueBadge = (s: Pick<Staff, "id" | "name" | "badgeIssuedAt">) => request(`/api/staff/${s.id}/badge`, {}, "POST", `「${s.name}」の担当者カードを${s.badgeIssuedAt ? "再発行" : "発行"}しました。レシートプリンタから出るカードを本人に渡してください。`);
  const paging = usePaging(list.data, { itemHeight: STAFF_ROW_HEIGHT });
  const nextOrder = list.data.reduce((max, s) => Math.max(max, s.sortOrder), 0) + 1;
  const weakNew = (form.manager || noManager) && staffPinSchema.safeParse(form.pin).success && weakPin(form.pin);
  const validNew = form.name.trim() && staffCodeSchema.safeParse(form.code).success && staffPinSchema.safeParse(form.pin).success && !weakNew;
  // テンキーは本文の下ではなく右の列に置く（下に積むと画面がスクロールしてしまう）。
  const keypad = useKeypadEnabled();
  return <>{/* 最初の登録（責任者がいない）は、担当者なしで操作できるようにする。 */}
    <CashierNav staffRequired={!noManager}/>
    <div className={keypad ? "keypad-layout" : ""}><div className="keypad-layout-main">
    {!canEdit && !list.loading && !noManager && <p className="alert" role="status">担当者の登録・変更は責任者だけができます。画面上部で、責任者 {managerNames} のIDとパスに切り替えてください。</p>}
    {noManager && <p className="alert" role="status">責任者がまだいません。運営用adminアカウントで最初の責任者を登録してください。</p>}
    {error && <Toast key={error} tone="error" onClose={() => setError("")}>{error}</Toast>}
    {message && <Toast key={message} tone="success" onClose={() => setMessage("")} autoHide={6000}>{message}</Toast>}
    <div className="management-layout">
      <section className="management-panel">
        <h2>登録済みの担当者（{list.data.length}人）</h2>
        {list.error && <p className="alert" role="alert">{list.error}</p>}
        {!list.loading && !list.data.length && <p className="empty">まだ登録されていません。</p>}
        <div className="staff-list paged" ref={paging.ref}>{paging.visible.map(s => <StaffRow key={s.id} staff={s} self={s.id === current?.staffId} disabled={!online || busy || !canEditRow(s)} canSetManager={canSetManager} busy={busy} onError={setError}
          onSave={(data, done) => save(s.id, data, done)} onDelete={() => request(`/api/staff/${s.id}`, {}, "DELETE", `「${s.name}」を削除しました。`)}
          badgeDisabled={!online || busy || !canEditRow(s) || !printer} badgeReason={badgeReason} storeName={storeName} onIssueBadge={() => issueBadge(s)}/>)}</div>
        {list.data.length > 0 && <Pager page={paging.page} pageCount={paging.pageCount} onPrev={paging.prev} onNext={paging.next}/>}
      </section>
      <form className="management-panel management-form" onSubmit={async e => { e.preventDefault(); if (!validNew) return; const id = crypto.randomUUID(), name = form.name.trim(); const failed = await save(id, { name: form.name.trim(), code: form.code, pin: form.pin, active: true, manager: form.manager || noManager, sortOrder: nextOrder }, `「${name}」を登録しました。`); if (failed) { setError(failed); return; }
        setForm({ name: "", code: "", pin: "", manager: false, badge: form.badge });
        // 登録に続けて担当者カードを印刷する。失敗しても登録はできているので、一覧から発行し直せることを伝える。
        if (form.badge && !badgeReason) { const badgeFailed = await issueBadge({ id, name, badgeIssuedAt: null }); if (badgeFailed) setError(`「${name}」を登録しましたが、担当者カードを発行できませんでした（${badgeFailed}）。一覧の「カード発行」で発行し直してください。`); } }}>
        <h2>担当者を登録<InfoButton manual="staff" section="登録"/></h2>
        <label>名前<input value={form.name} maxLength={40} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例：山田"/></label>
        <label>ID（数字1〜8桁）<NumericInput label="新しい担当者のID" kind="code" value={form.code} onChange={code => setForm({ ...form, code })} placeholder="例：0001"/></label>
        <label>パス（数字4〜8桁）<NumericInput label="新しい担当者のパス" kind="code" password value={form.pin} onChange={pin => setForm({ ...form, pin })}/></label>
        <label className="checkbox"><input type="checkbox" checked={form.manager || noManager} disabled={noManager || !canSetManager} onChange={e => setForm({ ...form, manager: e.target.checked })}/>責任者（会計の取消・入出金・精算・担当者管理ができる）</label>
        <label className="checkbox"><input type="checkbox" checked={form.badge && !badgeReason} disabled={!!badgeReason} onChange={e => setForm({ ...form, badge: e.target.checked })}/>担当者カード（QR）を印刷する（会計の画面で読み取ると、IDとパスを入れずに切り替わる）</label>
        {badgeReason && <p className="button-reason">{badgeReason}</p>}
        {form.badge && !badgeReason && <StaffBadgePreview name={form.name.trim()} storeName={storeName}/>}
        {weakNew && <p className="button-reason">{WEAK}</p>}
        <button disabled={!online || busy || !validNew || !canEdit}>{busy ? "登録中…" : form.badge && !badgeReason ? "登録してカードを印刷" : "登録する"}</button>
      </form>
    </div>
  </div>{keypad && <aside className="keypad-dock"><Keypad><StaffInfo staff={list.data}/></Keypad></aside>}</div></>;
}

type Modal = "edit" | "pin" | "badge" | "delete" | null;
function StaffRow({ staff, self, disabled, canSetManager, busy, onSave, onDelete, onError, badgeDisabled, badgeReason, storeName, onIssueBadge }: { staff: Staff; self: boolean; disabled: boolean; canSetManager: boolean; busy: boolean; onError: (message: string) => void; onSave: (data: Input, done: string) => Promise<string | null>; onDelete: () => Promise<string | null>; badgeDisabled: boolean; badgeReason: string; storeName: string; onIssueBadge: () => Promise<string | null> }) {
  const [modal, setModal] = useState<Modal>(null);
  const [name, setName] = useState(staff.name); const [code, setCode] = useState(staff.code ?? ""); const [manager, setManager] = useState(Boolean(staff.manager));
  const [pin, setPin] = useState(""); const [confirmPin, setConfirmPin] = useState("");
  const [error, setError] = useState("");
  const base: Input = { name: staff.name, code: staff.code, pin: "", active: staff.active, manager: Boolean(staff.manager), sortOrder: staff.sortOrder };
  function open(next: Modal) { setName(staff.name); setCode(staff.code ?? ""); setManager(Boolean(staff.manager)); setPin(""); setConfirmPin(""); setError(""); setModal(next); }
  // モーダルの中の操作はモーダルに、一覧から直接の操作（無効化など）は画面上部にエラーを出す（行の高さを変えない）。
  async function run(action: () => Promise<string | null>) { setError(""); const failed = await action(); if (failed) { if (modal) setError(failed); else onError(failed); } else setModal(null); }
  const editValid = name.trim() !== "" && staffCodeSchema.safeParse(code).success && (name.trim() !== staff.name || code !== staff.code || manager !== Boolean(staff.manager));
  const pinWeak = Boolean(staff.manager) && staffPinSchema.safeParse(pin).success && weakPin(pin);
  const pinValid = staffPinSchema.safeParse(pin).success && pin === confirmPin && !pinWeak;
  return <div className={`staff-row ${staff.active ? "" : "inactive"}`}>
    <div className="staff-row-info">
      <b>{staff.name}</b>{self && <span className="self-badge">自分</span>}
      {staff.manager && <span className="manager-badge">責任者</span>}
      {!staff.active && <span className="inactive-badge">無効</span>}
      {staff.mustChangePin && <span className="inactive-badge">パス変更待ち</span>}
      {!staff.code && <span className="inactive-badge">ID未設定</span>}
      <small>ID {staff.code || "—"}{staff.badgeIssuedAt ? `・カード発行 ${new Date(staff.badgeIssuedAt).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" })}` : "・カード未発行"}</small>
    </div>
    <div className="staff-row-actions">
      <button type="button" className="secondary" disabled={disabled} onClick={() => open("edit")}>編集</button>
      <button type="button" className="secondary" disabled={disabled} onClick={() => open("pin")}>パス変更</button>
      <button type="button" className="secondary" disabled={badgeDisabled || !staff.active} title={!staff.active ? "無効の担当者には発行できません" : badgeReason || undefined} onClick={() => open("badge")}>{staff.badgeIssuedAt ? "カード再発行" : "カード発行"}</button>
      <button type="button" className="secondary" disabled={disabled || !staff.code || (self && staff.active)} title={self && staff.active ? "自分自身は無効にできません" : undefined} onClick={() => run(() => onSave({ ...base, active: !staff.active }, `「${staff.name}」を${staff.active ? "無効" : "有効"}にしました。`))}>{staff.active ? "無効にする" : "有効に戻す"}</button>
      <button type="button" className="secondary danger" disabled={disabled || self} title={self ? "自分自身は削除できません" : undefined} onClick={() => open("delete")}>削除</button>
    </div>
    <ConfirmDialog open={modal === "edit"} title={`「${staff.name}」を編集`} confirmLabel="保存する" busy={busy} confirmDisabled={!editValid}
      onCancel={() => setModal(null)} onConfirm={() => run(() => onSave({ ...base, name: name.trim(), code, manager }, `「${name.trim()}」を保存しました。`))}>
      <label className="modal-field">名前<input value={name} maxLength={40} onChange={e => setName(e.target.value)}/></label>
      <label className="modal-field">ID（数字1〜8桁）<NumericInput label="ID" kind="code" value={code} onChange={setCode} autoFocus/></label>
      <label className="checkbox"><input type="checkbox" checked={manager} disabled={!canSetManager} onChange={e => setManager(e.target.checked)}/>責任者（会計の取消・入出金・精算・担当者管理ができる）</label>
      <Keypad/>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
    <ConfirmDialog open={modal === "pin"} title={`「${staff.name}」のパスを変更`} confirmLabel="パスを変更する" busy={busy} confirmDisabled={!pinValid}
      onCancel={() => setModal(null)} onConfirm={() => run(() => onSave({ ...base, pin }, `「${staff.name}」のパスを変更しました。`))}>
      <p>責任者として、今のパスを入れずに上書きします。変更したパスは本人に伝えてください。</p>
      <label className="modal-field">新しいパス（数字4〜8桁）<NumericInput label="新しいパス" kind="code" password value={pin} onChange={setPin} autoFocus/></label>
      <label className="modal-field">新しいパス（確認）<NumericInput label="新しいパス（確認）" kind="code" password value={confirmPin} onChange={setConfirmPin}/></label>
      {confirmPin && pin !== confirmPin && <p className="button-reason">新しいパスが一致しません。</p>}
      {pinWeak && <p className="button-reason">{WEAK}</p>}
      <Keypad/>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
    <ConfirmDialog open={modal === "badge"} title={`「${staff.name}」の担当者カードを${staff.badgeIssuedAt ? "再発行" : "発行"}しますか？`} confirmLabel={staff.badgeIssuedAt ? "再発行して印刷" : "発行して印刷"} busy={busy}
      onCancel={() => setModal(null)} onConfirm={() => run(onIssueBadge)}>
      <p>レシートプリンタに担当者カード（名札）を印刷します。裏の QR を会計の画面で QR リーダーに読ませると、IDとパスを入れずにこの担当者に切り替わります。</p>
      <StaffBadgePreview name={staff.name} storeName={storeName} reissue={!!staff.badgeIssuedAt}/>
      {staff.badgeIssuedAt ? <p><b>再発行すると、今までのカードは使えなくなります。</b>なくしたとき・人に見られたときに再発行してください。</p> : <p>カードは本人に渡し、ほかの人に貸さないよう伝えてください。</p>}
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
    <ConfirmDialog open={modal === "delete"} title={`「${staff.name}」を削除しますか？`} confirmLabel="削除する" busy={busy}
      onCancel={() => setModal(null)} onConfirm={() => run(onDelete)}>
      <p>削除するとこの担当者のIDとパス・担当者カードでは切り替えできなくなります。過去の会計やレジの記録に残っている名前は消えません。</p>
      <p>一時的に使わないだけなら「無効にする」を使ってください。</p>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
  </div>;
}

/** テンキーの上に出す、責任者と権限の要点。 */
function StaffInfo({ staff }: { staff: Staff[] }) {
  const managers = staff.filter(s => s.manager && s.active);
  return <>
    <h3>責任者（{managers.length}人）</h3>
    <dl className="info-list">{managers.length ? managers.map(s => <div key={s.id}><dt>{s.name}</dt><dd>ID {s.code}</dd></div>) : <div><dt>まだいません</dt><dd>—</dd></div>}</dl>
    <p className="info-note">責任者だけができる操作：会計の取消（現金返金）・入出金・精算・担当者の登録と変更・他人のパスの上書き。</p>
    <dl className="info-list">
      <div><dt>有効な担当者</dt><dd>{staff.filter(s => s.active).length}人</dd></div>
      <div><dt>無効</dt><dd>{staff.filter(s => !s.active).length}人</dd></div>
    </dl>
  </>;
}
