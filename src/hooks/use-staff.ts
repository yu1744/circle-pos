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
 * この端末で操作している担当者。端末に保存し、画面を移動・再読み込みしても引き継ぐ。
 * 同じ画面内の複数の部品が同じ値を見るよう、変更はイベントで知らせる。
 */
const KEY = "pos-current-staff";
const EVENT = "pos-current-staff-change";
function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback); window.addEventListener("storage", callback);
  return () => { window.removeEventListener(EVENT, callback); window.removeEventListener("storage", callback); };
}
const read = () => { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } };
export function setCurrentStaffId(id: string) {
  try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* 保存できなくても画面内では選択を続ける */ }
  window.dispatchEvent(new Event(EVENT));
}
/** 選択中の担当者。登録が消えた・無効になった担当者は未選択として扱う。 */
export function useCurrentStaff() {
  const id = useSyncExternalStore(subscribe, read, () => "");
  const list = useStaffList();
  const staff = list.data.find(s => s.id === id && s.active) ?? null;
  return { staff, list };
}
