import { fixtures } from "./fixtures";
import { EMPTY_STORE } from "../../src/lib/store/domain";
export function useStoreSettings() { return { ...EMPTY_STORE, ...fixtures().store, loading: false }; }
export type { StoreLogo } from "../../src/hooks/use-store";
export function useStoreLogo() { return { value: fixtures().storeLogo ?? null, loading: false }; }
