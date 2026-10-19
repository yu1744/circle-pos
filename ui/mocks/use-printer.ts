import { fixtures } from "./fixtures";
export type { PrinterStatus } from "../../src/hooks/use-printer";
export function usePrinterStatus() { return fixtures().printers ?? []; }
