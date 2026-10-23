import { fixtures } from "./fixtures";
export function usePathname() { return fixtures().path ?? "/"; }
/** 画面の移動はせず、移動先を window.__navigated に残す（テストから確かめる）。 */
export function useRouter() {
  const record = (href: string) => { (window as unknown as { __navigated?: string[] }).__navigated = [...((window as unknown as { __navigated?: string[] }).__navigated ?? []), href]; };
  return { push: record, replace: record, back() {}, forward() {}, refresh() {}, prefetch() {} };
}
