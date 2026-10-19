"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { collection, onSnapshot, orderBy, query } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";
import type { Staff } from "@/types/order";

export function useStaffList() {
  const [state, setState] = useState<{ data: Staff[]; loading: boolean; error: string }>({ data: [], loading: true, error: "" });
  useEffect(() => onSnapshot(query(collection(firebaseClient().db, "staff"), orderBy("sortOrder", "asc")),
    snapshot => setState({ data: snapshot.docs.map(d => ({ ...d.data(), id: d.id }) as Staff), loading: false, error: "" }),
    error => setState({ data: [], loading: false, error: `担当者を取得できません（${error.code}）。` })), []);
  return state;
}

/**
 * この端末で操作している担当者。IDとパスで切り替えたときにサーバーが発行したトークンを端末に保存し、
 * 画面を移動・再読み込みしても引き継ぐ。同じ画面内の複数の部品が同じ値を見るよう、変更はイベントで知らせる。
 */
export type CurrentStaff = { token: string; staffId: string; staffName: string; expiresAt: number };
const KEY = "pos-current-staff";
const EVENT = "pos-current-staff-change";
function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback); window.addEventListener("storage", callback);
  return () => { window.removeEventListener(EVENT, callback); window.removeEventListener("storage", callback); };
}
const read = () => { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } };
export function setCurrentStaff(value: CurrentStaff | null) {
  try { if (value) localStorage.setItem(KEY, JSON.stringify(value)); else localStorage.removeItem(KEY); } catch { /* 保存できない端末では再読み込みで切り替えが外れる */ }
  window.dispatchEvent(new Event(EVENT));
}
function parse(raw: string): CurrentStaff | null {
  try { const value = JSON.parse(raw) as CurrentStaff; return typeof value?.token === "string" ? value : null; } catch { return null; }
}
/** 切り替え中の担当者。期限切れ・無効になった担当者は未選択として扱う。 */
export function useCurrentStaff() {
  const raw = useSyncExternalStore(subscribe, read, () => "");
  const list = useStaffList();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(timer); }, []);
  const stored = raw ? parse(raw) : null;
  const valid = stored && stored.expiresAt > now && (list.loading || list.data.some(s => s.id === stored.staffId && s.active));
  const isManager = Boolean(valid && list.data.find(s => s.id === stored.staffId)?.manager);
  return { staff: valid ? stored : null, isManager, list };
}
