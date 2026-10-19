import { fixtures } from "./fixtures";
export function useRegisterState() {
  return { data: fixtures().registerState ?? { sessionId: null, lastCarryOver: 0, updatedAt: 0 }, loading: false, error: "" };
}
export function useRegisterSession(sessionId: string | null | undefined) {
  return { session: sessionId ? fixtures().session ?? null : null, events: sessionId ? fixtures().events ?? [] : [] };
}
export function useRecentSessions() { return fixtures().history ?? []; }
export async function loadSessionEvents() { return fixtures().events ?? []; }
