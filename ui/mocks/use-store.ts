import { fixtures } from "./fixtures";
import { EMPTY_STORE } from "../../src/lib/store/domain";
export function useStoreSettings() { return { ...EMPTY_STORE, ...fixtures().store, loading: false }; }
