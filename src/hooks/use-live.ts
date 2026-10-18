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
export function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update(); window.addEventListener("online", update); window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  return online;
}
