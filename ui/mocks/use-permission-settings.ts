import { useSyncExternalStore } from "react";
import { fixtures, fixturesVersion, subscribeFixtures } from "./fixtures";
import { permissionsOf } from "../../src/lib/permissions/domain";

/** テストで渡した権限（settings/permissions）。渡さなければ既定。 */
export function usePermissionSettings() {
  useSyncExternalStore(subscribeFixtures, fixturesVersion, fixturesVersion);
  return { levels: permissionsOf(fixtures().permissions), loading: false };
}
