import { useEffect, useSyncExternalStore } from "react";
import { fixtures, fixturesVersion, subscribeFixtures } from "./fixtures";
import { customerViewOf } from "../../src/lib/customer-display/domain";
import type { Order } from "../../src/types/order";

export function useCustomerDisplayId() { return fixtures().customerDisplayId ?? "main"; }
/** 受付・会計から送る内容は、送らずに window.__customerView に残す（テストで確かめる）。 */
export function usePublishCustomerDisplay(order: Order | null | undefined, cash: string | null) {
  const view = customerViewOf(order, cash);
  const key = JSON.stringify(view);
  const w = window as unknown as { __customerView?: unknown };
  useEffect(() => { w.__customerView = view; }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // 本物と同じく、明細を閉じたら「いらっしゃいませ」に戻す。
  useEffect(() => () => { w.__customerView = { phase: "idle" }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
export function useCustomerDisplay(_displayId: string | null) {
  useSyncExternalStore(subscribeFixtures, fixturesVersion, fixturesVersion);
  return { data: fixtures().customerDisplay ?? null, loading: false, error: "" };
}
