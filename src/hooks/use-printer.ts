"use client";
import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";

export type PrinterStatus = { id: string; lastSeenAt: number; waiting?: number; lastError?: string; lastErrorAt?: number };
/** 番号札プリンタの状態。プリンタが一度も問い合わせてきていなければ空。 */
export function usePrinterStatus() {
  const [printers, setPrinters] = useState<PrinterStatus[]>([]);
  useEffect(() => onSnapshot(collection(firebaseClient().db, "printerStatus"),
    snapshot => setPrinters(snapshot.docs.map(d => ({ ...d.data(), id: d.id }) as PrinterStatus)), () => setPrinters([])), []);
  return printers;
}
