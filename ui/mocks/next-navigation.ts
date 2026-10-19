import { fixtures } from "./fixtures";
export function usePathname() { return fixtures().path ?? "/"; }
