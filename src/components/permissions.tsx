"use client";
import { useEffect, useRef, useState } from "react";
import { Lock } from "lucide-react";
import { usePermissions } from "@/hooks/use-permissions";
import { useOnline } from "@/hooks/use-live";
import { LOCKED_PERMISSIONS, PERMISSION_LEVEL_LABEL, PERMISSIONS, permissionChanges, type PermissionLevel, type PermissionSettings } from "@/lib/permissions/domain";
import { post } from "./session";
import { CashierNav } from "./section-nav";
import { ConfirmDialog } from "./ui";
import { Toast } from "./toast";
import styles from "./permissions.module.css";
import { InfoButton } from "./manual-dialog";

/**
 * 権限。操作ごとに「責任者だけ」か「担当者ならだれでも」かを切り替える。
 * 変えられるのは責任者だけ（担当者が自分で権限を開けられないよう、この画面自体はいつも責任者だけ）。守りはサーバーにある。
 */
export function PermissionsManager() {
  const { staff, isManager, permissions } = usePermissions();
  const online = useOnline();
  const [draft, setDraft] = useState<PermissionSettings>(permissions.levels);
  const [dirty, setDirty] = useState(false); const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const guard = useRef(false);
  // 変えていない間は、ほかの端末で変えた内容に追従する。
  useEffect(() => { if (!dirty) setDraft(permissions.levels); }, [permissions.levels, dirty]);
  const changes = permissionChanges(permissions.levels, draft);
  const canEdit = online && isManager && !permissions.loading;
  const reason = !staff ? "担当者を設定すると見られます。変えられるのは責任者だけです。" : !isManager ? "権限は責任者だけが変えられます。画面上部で責任者のIDとパスに切り替えてください。" : !online ? "オフラインのため保存できません。" : "";
  const set = (key: keyof PermissionSettings, level: PermissionLevel) => { setDraft({ ...draft, [key]: level }); setDirty(true); setMessage(""); };
  async function save() {
    if (guard.current || !staff) return;
    guard.current = true; setBusy(true); setError("");
    try { await post("/api/settings/permissions", { staffToken: staff.token, permissions: draft }); setDirty(false); setConfirming(false); setMessage("権限を保存しました。"); }
    catch (e) { setError((e as Error).message); setConfirming(false); }
    finally { guard.current = false; setBusy(false); }
  }
  return <>
    <CashierNav/>
    {error && <Toast key={error} tone="error" onClose={() => setError("")}>{error}</Toast>}
    {message && <Toast key={message} tone="success" onClose={() => setMessage("")} autoHide={6000}>{message}</Toast>}
    <div className="management-layout">
      <form className={`management-panel ${styles.form}`} onSubmit={e => { e.preventDefault(); if (changes.length) setConfirming(true); }}>
        <h2>操作ごとの権限<InfoButton manual="permissions" section="切り替え"/></h2>
        <p className="device-note">「担当者ならだれでも」にした操作は、責任者でない担当者もできるようになります。どの操作も、担当者を設定していないとできません。</p>
        <fieldset disabled={!canEdit || busy}>
          <ul className={styles.list}>{PERMISSIONS.map(p => <li key={p.key} className={styles.row}>
            <span className={styles.name}><span><span className={styles.screen}>{p.screen}</span><b>{p.label}</b>{draft[p.key] !== permissions.levels[p.key] && <span className={styles.changed}>変更あり</span>}</span><small>{p.text}</small></span>
            <span className="segmented" role="radiogroup" aria-label={p.label}>{(["manager", "staff"] as const).map(level => <button type="button" key={level} role="radio" aria-checked={draft[p.key] === level} className={draft[p.key] === level ? "" : "secondary"} onClick={() => set(p.key, level)}>{PERMISSION_LEVEL_LABEL[level]}</button>)}</span>
          </li>)}</ul>
        </fieldset>
        {reason && <p className="button-reason">{reason}</p>}
        <div className={styles.actions}>
          <button type="button" className="secondary" disabled={!dirty || busy} onClick={() => { setDraft(permissions.levels); setDirty(false); }}>元に戻す</button>
          <button type="submit" disabled={!canEdit || busy || !changes.length}>{busy ? "保存しています…" : changes.length ? `${changes.length}件の変更を保存` : "変更はありません"}</button>
        </div>
      </form>
      <section className="management-panel">
        <h2><Lock size={18}/>いつも責任者だけの操作</h2>
        <ul className={styles.locked}>{LOCKED_PERMISSIONS.map(p => <li key={p.label}><b>{p.label}</b><small>{p.reason}</small></li>)}</ul>
      </section>
    </div>
    <ConfirmDialog open={confirming} title="権限を変えますか？" confirmLabel="保存する" cancelLabel="戻る" busy={busy} onCancel={() => setConfirming(false)} onConfirm={() => void save()}>
      <ul>{changes.map(c => <li key={c.key}>{c.label}：{c.change}</li>)}</ul>
      <p>保存すると、すべての受付・会計の端末にすぐ効きます。変えた内容は操作ログに残ります。</p>
    </ConfirmDialog>
  </>;
}
