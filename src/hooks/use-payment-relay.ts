"use client";
import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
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
/**
 * この注文の、待機中の依頼。PC の受付・会計で使う（別の注文に切り替えて戻ってきても、送った依頼を見て取り消せるように、
 * 画面の中で覚えるのではなく、注文ごとに探す）。いちばん新しいものを返す。
 */
export function useOrderRelay(orderId: string) {
  const [relay, setRelay] = useState<PaymentRelay | null>(null);
  useEffect(() => onSnapshot(query(collection(firebaseClient().db, "paymentRelays"), where("orderId", "==", orderId), where("status", "==", "waiting")), snapshot => {
    setRelay(snapshot.docs.map(d => ({ ...d.data(), id: d.id }) as PaymentRelay).sort((a, b) => b.createdAt - a.createdAt)[0] ?? null);
  }, () => setRelay(null)), [orderId]);
  return relay;
}
