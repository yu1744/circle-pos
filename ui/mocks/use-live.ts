import { fixtures } from "./fixtures";
import type { Call, Order, Product } from "../../src/types/order";

type Collections = { products: Product; orders: Order; calls: Call };
export function useLive<K extends keyof Collections>(name: K, allOrders = false) {
  const all = (fixtures()[name] ?? []) as Collections[K][];
  // 本物と同じく、allOrders でないときの orders は受け渡し前の注文だけ。
  const data = name === "orders" && !allOrders ? (all as Order[]).filter(o => o.fulfillmentStatus === "pending") as Collections[K][] : all;
  return { data, loading: false, error: "", fresh: true };
}
export function useOnline() { return true; }
