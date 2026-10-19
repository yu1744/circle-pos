"use client";
import { useEffect, useState } from "react";
import { collection, doc, getDocs, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";
import type { RegisterEvent, RegisterSession, RegisterState } from "@/types/order";

/** レジが営業中かどうか。loading の間は営業中とも準備中とも決めない。 */
export function useRegisterState() {
  const [state, setState] = useState<{ data: RegisterState | null; loading: boolean; error: string }>({ data: null, loading: true, error: "" });
  useEffect(() => onSnapshot(doc(firebaseClient().db, "registerState", "current"),
    snapshot => setState({ data: (snapshot.data() as RegisterState | undefined) ?? { sessionId: null, lastCarryOver: 0, updatedAt: 0 }, loading: false, error: "" }),
    error => setState({ data: null, loading: false, error: `レジの状態を取得できません（${error.code}）。` })), []);
  return state;
}
export function useRegisterSession(sessionId: string | null | undefined) {
  const [state, setState] = useState<{ session: RegisterSession | null; events: RegisterEvent[] }>({ session: null, events: [] });
  useEffect(() => {
    setState({ session: null, events: [] });
    if (!sessionId) return;
    const ref = doc(firebaseClient().db, "registerSessions", sessionId);
    const stopSession = onSnapshot(ref, snapshot => setState(previous => ({ ...previous, session: snapshot.exists() ? { ...snapshot.data(), id: snapshot.id } as RegisterSession : null })));
    const stopEvents = onSnapshot(query(collection(ref, "events"), orderBy("createdAt", "desc")), snapshot => setState(previous => ({ ...previous, events: snapshot.docs.map(d => ({ ...d.data(), id: d.id }) as RegisterEvent) })));
    return () => { stopSession(); stopEvents(); };
  }, [sessionId]);
  return state;
}
/** 精算履歴。複合インデックスを増やさないよう、開始日時の新しい順に取って締め済みだけを使う。 */
export function useRecentSessions(count = 20) {
  const [sessions, setSessions] = useState<RegisterSession[]>([]);
  useEffect(() => onSnapshot(query(collection(firebaseClient().db, "registerSessions"), orderBy("openedAt", "desc"), limit(count)),
    snapshot => setSessions(snapshot.docs.map(d => ({ ...d.data(), id: d.id }) as RegisterSession).filter(s => s.status === "closed"))), [count]);
  return sessions;
}
/** 締めた営業の記録を1回だけ読む（精算レポートのCSV用）。 */
export async function loadSessionEvents(sessionId: string) {
  const snapshot = await getDocs(query(collection(firebaseClient().db, "registerSessions", sessionId, "events"), orderBy("createdAt", "asc")));
  return snapshot.docs.map(d => ({ ...d.data(), id: d.id }) as RegisterEvent);
}
