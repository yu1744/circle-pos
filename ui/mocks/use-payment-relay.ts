import { fixtures } from "./fixtures";
import type { PaymentRelay } from "../../src/hooks/use-payment-relay";
export type { PaymentRelay };
export function useWaitingRelays() { return { data: (fixtures().relays ?? []).filter(r => r.status === "waiting"), loading: false, error: "" }; }
export function useOrderRelay(orderId: string) { return (fixtures().relays ?? []).filter(r => r.orderId === orderId && r.status === "waiting").sort((a, b) => b.createdAt - a.createdAt)[0] ?? null; }
