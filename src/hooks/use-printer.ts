"use client";
import { useEffect, useState } from "react";
import { collection, doc, onSnapshot } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";
import { DEFAULT_DEVICE_SETTINGS, deviceSettingsOf, type DeviceSettings } from "@/lib/devices/domain";
import type { PrintFailure } from "@/lib/printer/failure";

export type PrinterStatus = { id: string; lastSeenAt: number; waiting?: number; lastError?: string; lastErrorAt?: number; lastFailure?: PrintFailure | null };
/** 番号札プリンタの状態。プリンタが一度も問い合わせてきていなければ空。 */
export function usePrinterStatus() {
  const [printers, setPrinters] = useState<PrinterStatus[]>([]);
  useEffect(() => onSnapshot(collection(firebaseClient().db, "printerStatus"),
    snapshot => setPrinters(snapshot.docs.map(d => ({ ...d.data(), id: d.id }) as PrinterStatus)), () => setPrinters([])), []);
  return printers;
}
/** 周辺機器を使うかどうか（全端末共通）。読み込むまでは既定値（どちらも使う）で扱う。 */
export function useDeviceSettings() {
  const [settings, setSettings] = useState<DeviceSettings & { loading: boolean }>({ ...DEFAULT_DEVICE_SETTINGS, loading: true });
  useEffect(() => onSnapshot(doc(firebaseClient().db, "settings", "devices"),
    snapshot => setSettings({ ...deviceSettingsOf(snapshot.data()), loading: false }), () => setSettings({ ...DEFAULT_DEVICE_SETTINGS, loading: false })), []);
  return settings;
}
