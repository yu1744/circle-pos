import { useSyncExternalStore } from "react";
import { fixtures, fixturesVersion, subscribeFixtures } from "./fixtures";
import type { Call, Order, Product } from "../../src/types/order";

type Collections = { products: Product; orders: Order; calls: Call };
export function useLive<K extends keyof Collections>(name: K, allOrders = false) {
  useSyncExternalStore(subscribeFixtures, fixturesVersion, fixturesVersion);
  const all = (fixtures()[name] ?? []) as Collections[K][];
  // 本物と同じく、allOrders でないときの orders は受け渡し前の注文だけ。
  const data = name === "orders" && !allOrders ? (all as Order[]).filter(o => o.fulfillmentStatus === "pending") as Collections[K][] : all;
  return { data, loading: false, error: "", fresh: true };
}
export function useOnline() { return true; }
/** 本物と同じく、受け渡し前の注文と今の営業の注文だけを新しい順に返す（テストのデータに sessionId がない注文は今の営業として扱う）。 */
export function useCashierOrders(sessionId: string | null) {
  useSyncExternalStore(subscribeFixtures, fixturesVersion, fixturesVersion);
  const all = (fixtures().orders ?? []) as Order[];
  const data = all.filter(o => o.fulfillmentStatus === "pending" || (!!sessionId && (o.sessionId ?? sessionId) === sessionId)).sort((a, b) => b.createdAt - a.createdAt);
  return { data, loading: false, error: "", fresh: true };
}
