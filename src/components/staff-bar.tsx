"use client";
import { SuccessToast } from "./toast";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { setCurrentStaff, useCurrentStaff, type CurrentStaff } from "@/hooks/use-staff";
import { useOnline } from "@/hooks/use-live";
import { staffBadgeFromQr, staffCodeSchema, staffPinSchema, weakPin } from "@/lib/staff/domain";
import { useQrScanner } from "@/hooks/use-qr";
import { playSound } from "@/lib/sound";
import { post } from "./session";
import { ConfirmDialog } from "./ui";
import { Keypad, NumericInput } from "./keypad";
import { CameraQrButton } from "./camera-qr";

type SignIn = CurrentStaff | { pinChangeRequired: true };

/**
 * お金を扱う画面の上に置く担当者欄。IDとパスで切り替える。
 * required のときは、担当者を設定するまで切り替えのダイアログを閉じられないようにして、画面を操作させない。
 * badgeScan のときは、担当者カード（QR）を QR リーダーで読むだけでも切り替える（QR リーダーがある会計の画面だけ）。
 */
export function StaffBar({ required = true, badgeScan = false }: { required?: boolean; badgeScan?: boolean }) {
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
  // 担当者カード（QR）。ダイアログが開いていても読む。結果は、ダイアログが開いていればダイアログに、閉じていれば担当者欄に出す。
  const [badgeMessage, setBadgeMessage] = useState(""); const [badgeError, setBadgeError] = useState("");
  useEffect(() => {
    if (!badgeMessage && !badgeError) return;
    const timer = setTimeout(() => { setBadgeMessage(""); setBadgeError(""); }, 6000);
    return () => clearTimeout(timer);
  }, [badgeMessage, badgeError]);
  function signInBadge(badge: string) {
    if (!online || guard.current) return;
    guard.current = true; setBusy(true); setBadgeMessage(""); setBadgeError("");
    const previous = staff;
    void post<CurrentStaff>("/api/staff/sign-in-badge", { badge })
      .then(result => {
        setCurrentStaff(result);
        if (previous && previous.token !== result.token) void post("/api/staff/sign-out", { staffToken: previous.token }).catch(() => undefined);
        setOpen(false); reset();
        setBadgeMessage(`担当者カードで${result.staffName}さんに切り替えました。`);
      })
      .catch(e => { playSound("error"); if (open || locked) setError((e as Error).message); else setBadgeError((e as Error).message); })
      .finally(() => { guard.current = false; setBusy(false); });
  }
  useQrScanner(text => {
    const badge = staffBadgeFromQr(text);
    if (badge) signInBadge(badge);
  }, badgeScan);
  // 自分のパスの変更（今のパスが必要）。
  const [changeOpen, setChangeOpen] = useState(false);
  const [currentPin, setCurrentPin] = useState(""); const [nextPin, setNextPin] = useState(""); const [nextConfirm, setNextConfirm] = useState("");
  const [changeError, setChangeError] = useState(""); const [changed, setChanged] = useState(false);
  const nextWeak = isManager && staffPinSchema.safeParse(nextPin).success && weakPin(nextPin);
  const changeValid = staffPinSchema.safeParse(currentPin).success && staffPinSchema.safeParse(nextPin).success && nextPin === nextConfirm && !nextWeak;
  async function changePin() {
    if (guard.current || !staff) return;
    guard.current = true; setBusy(true); setChangeError("");
    try { await post("/api/staff/change-pin", { staffToken: staff.token, currentPin, newPin: nextPin }); setChangeOpen(false); setChanged(true); }
    catch (e) { setChangeError((e as Error).message); setCurrentPin(""); }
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
    <button type="button" className={staff ? "secondary" : ""} disabled={!online} onClick={() => { reset(); setOpen(true); }}>{staff ? "切り替え" : "IDとパスを入力"}</button>
    {staff && <button type="button" className="secondary" onClick={() => { setCurrentPin(""); setNextPin(""); setNextConfirm(""); setChangeError(""); setChanged(false); setChangeOpen(true); }}>パス変更</button>}
    {staff && <button type="button" className="secondary" onClick={signOut}>外れる</button>}
    {changed && <span role="status">パスを変更しました。</span>}
    {/* 担当者欄は画面上部で小さく畳むので、カードで切り替えた結果は画面の上に重ねて数秒出す。 */}
    {badgeMessage && <SuccessToast>{badgeMessage}</SuccessToast>}
    {badgeError && <p className="alert staff-toast" role="alert">{badgeError}</p>}
    {!staff && !required && <span>担当者のIDとパスを入力すると、会計やレジ操作ができます。</span>}
    {list.error && <span role="alert">{list.error}</span>}
    <ConfirmDialog open={changeOpen && !!staff} title={`${staff?.staffName ?? ""}さんのパスを変更`} confirmLabel="パスを変更する" busy={busy} confirmDisabled={!changeValid || !online}
      onCancel={() => setChangeOpen(false)} onConfirm={changePin}>
      <label className="modal-field">今のパス<NumericInput label="今のパス" kind="code" value={currentPin} onChange={setCurrentPin} password autoFocus/></label>
      <label className="modal-field">新しいパス（数字4〜8桁）<NumericInput label="新しいパス" kind="code" value={nextPin} onChange={setNextPin} password/></label>
      <label className="modal-field">新しいパス（確認）<NumericInput label="新しいパス（確認）" kind="code" value={nextConfirm} onChange={setNextConfirm} password/></label>
      {nextConfirm && nextPin !== nextConfirm && <p className="button-reason">新しいパスが一致しません。</p>}
      {nextWeak && <p className="button-reason">責任者のパスに、同じ数字の繰り返しや連番（0000・1234など）は使えません。</p>}
      <Keypad/>
      {changeError && <p className="alert" role="alert">{changeError}</p>}
    </ConfirmDialog>
    <ConfirmDialog open={open || locked} title={changing ? "新しいパスを設定してください" : "担当者のIDとパスを入力してください"} confirmLabel={changing ? "パスを変更して切り替える" : "切り替える"}
      hideCancel={locked} busy={busy} confirmDisabled={!valid || !online}
      onCancel={() => { if (!locked) { setOpen(false); reset(); } }} onConfirm={signIn}>
      {locked && <p>この画面は、担当者を設定してから操作できます。</p>}
      {badgeScan && !changing && <p className="staff-badge-hint">担当者カード（QR）を QR リーダーで読み取っても切り替えられます。</p>}
      {!changing && <CameraQrButton label="担当者QRをカメラで読み取る" title="担当者カードを読み取る" facingMode="user" parse={staffBadgeFromQr} disabled={busy || !online} onRead={badge => { playSound("scan"); signInBadge(badge); }}/>}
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
        <button type="submit" hidden/>
      </form>
      <Keypad/>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
  </div>;
}
