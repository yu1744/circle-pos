import { fixtures } from "./fixtures";
export type { CurrentStaff } from "../../src/hooks/use-staff";
export function useStaffList() { return { data: fixtures().staff ?? [], loading: false, error: "" }; }
export function setCurrentStaff() { /* テストでは切り替えない */ }
export function useCurrentStaff() {
  const list = useStaffList();
  const staff = fixtures().currentStaff ?? null;
  return { staff, isManager: Boolean(staff && list.data.find(s => s.id === staff.staffId)?.manager), list };
}
