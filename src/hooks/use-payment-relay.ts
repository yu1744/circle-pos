"use client";
import { useEffect, useState } from "react";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";

/** PC の受付・会計からスマホの「決済待機」画面へ送った Square 決済の依頼。 */
export type PaymentRelay = {
  id: string; orderId: string; callNumber: string; amount: number; items: { name: string; quantity: number }[];
  status: "waiting" | "started" | "cancelled"; createdAt: number; staffName?: string; startedAt?: number | null;
};
/** 待機中の依頼（古い順）。スマホの決済待機画面で使う。 */
export function useWaitingRelays() {
  const [state, setState] = useState<{ data: PaymentRelay[]; loading: boolean; error: string }>({ data: [], loading: true, error: "" });
  useEffect(() => onSnapshot(query(collection(firebaseClient().db, "paymentRelays"), where("status", "==", "waiting")), snapshot => {
    setState({ data: snapshot.docs.map(d => ({ ...d.data(), id: d.id }) as PaymentRelay).sort((a, b) => a.createdAt - b.createdAt), loading: false, error: "" });
  }, error => setState(previous => ({ ...previous, loading: false, error: `決済の依頼を受け取れません（${error.code}）。接続・権限を確認してください。` }))), []);
  return state;
}
/** 送った依頼の状態。PC の受付・会計で、スマホが決済を始めたかを見るのに使う。 */
export function useRelay(id: string | null) {
  const [relay, setRelay] = useState<PaymentRelay | null>(null);
  useEffect(() => {
    if (!id) { setRelay(null); return; }
    return onSnapshot(doc(firebaseClient().db, "paymentRelays", id), snapshot => setRelay(snapshot.exists() ? { ...snapshot.data(), id: snapshot.id } as PaymentRelay : null), () => setRelay(null));
  }, [id]);
  return relay;
}
