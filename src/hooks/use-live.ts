"use client";
import { useEffect, useState } from "react";
import { collection, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";
import type { Call, Order, Product } from "@/types/order";

type Collections = { products: Product; orders: Order; calls: Call };
export function useLive<K extends keyof Collections>(name: K, allOrders = false) {
  const [state, setState] = useState<{ data: Collections[K][]; loading: boolean; error: string; fresh: boolean }>({ data: [], loading: true, error: "", fresh: false });
  useEffect(() => {
    const ref = collection(firebaseClient().db, name);
    const q = name === "orders" && allOrders ? query(ref, orderBy("createdAt", "desc")) : name === "orders" ? query(ref, where("fulfillmentStatus", "==", "pending"), orderBy("createdAt", "asc"))
      : query(ref, orderBy(name === "products" ? "sortOrder" : "queuedAt", "asc"));
    return onSnapshot(q, { includeMetadataChanges: true }, snapshot => {
      setState({ data: snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }) as Collections[K]), loading: false, error: "", fresh: !snapshot.metadata.fromCache });
    }, error => setState(previous => ({ ...previous, loading: false, fresh: false, error: `データを取得できません（${error.code}）。接続・権限・Firestoreのインデックスを確認してください。` })));
  }, [name, allOrders]);
  return state;
}
/**
 * 受付・会計で見る注文：受け渡し前の注文と、今の営業（sessionId）に受け付けた注文。
 * 全期間の注文を読むと、営業日が増えるほど遅く・読み取りの費用も増えるので、2つに絞って読み、画面で合わせる（新しい順）。
 * どちらも等価の条件だけ（今の営業の方は並べ替えも画面で行う）なので、複合インデックスを増やさずに済む。
 */
export function useCashierOrders(sessionId: string | null) {
  const pending = useLive("orders");
  const [current, setCurrent] = useState<{ data: Order[]; loading: boolean; error: string; fresh: boolean }>({ data: [], loading: true, error: "", fresh: false });
  useEffect(() => {
    if (!sessionId) { setCurrent({ data: [], loading: false, error: "", fresh: true }); return; }
    setCurrent(previous => ({ ...previous, loading: true }));
    return onSnapshot(query(collection(firebaseClient().db, "orders"), where("sessionId", "==", sessionId)), { includeMetadataChanges: true }, snapshot => {
      setCurrent({ data: snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }) as Order), loading: false, error: "", fresh: !snapshot.metadata.fromCache });
    }, error => setCurrent(previous => ({ ...previous, loading: false, fresh: false, error: `データを取得できません（${error.code}）。接続・権限を確認してください。` })));
  }, [sessionId]);
  const byId = new Map<string, Order>();
  for (const order of [...current.data, ...pending.data]) byId.set(order.id, order);
  return {
    data: [...byId.values()].sort((a, b) => b.createdAt - a.createdAt),
    loading: pending.loading || current.loading, error: pending.error || current.error, fresh: pending.fresh && current.fresh,
  };
}
export function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update(); window.addEventListener("online", update); window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  return online;
}
