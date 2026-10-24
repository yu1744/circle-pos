import { useSyncExternalStore } from "react";
import { fixtures, subscribeFixtures, fixturesVersion } from "./fixtures";
export function useRecommendations() {
  useSyncExternalStore(subscribeFixtures, fixturesVersion, fixturesVersion);
  return { rules: fixtures().recommendations ?? [], loading: false, error: "" };
}
