import { fixtures } from "./fixtures";
import { DEFAULT_DEVICE_SETTINGS } from "../../src/lib/devices/domain";
export type { PrinterStatus } from "../../src/hooks/use-printer";
export function usePrinterStatus() { return fixtures().printers ?? []; }
export function useDeviceSettings() { return { ...DEFAULT_DEVICE_SETTINGS, ...fixtures().devices, loading: false }; }
