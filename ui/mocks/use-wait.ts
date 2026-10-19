import { fixtures } from "./fixtures";
export function useWaitEstimate() { return fixtures().waitMinutes ?? null; }
