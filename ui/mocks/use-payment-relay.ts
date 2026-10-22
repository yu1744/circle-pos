import { fixtures } from "./fixtures";
import type { PaymentRelay } from "../../src/hooks/use-payment-relay";
export type { PaymentRelay };
export function useWaitingRelays() { return { data: (fixtures().relays ?? []).filter(r => r.status === "waiting"), loading: false, error: "" }; }
export function useRelay(id: string | null) { return id ? (fixtures().relays ?? []).find(r => r.id === id) ?? null : null; }
