"use client";
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";
import { EMPTY_STORE, storeSettingsOf, type StoreSettings } from "@/lib/store/domain";
import type { RasterImage } from "@/lib/printer/raster";

/** 店舗の情報（settings/store）。読み込むまでは空で扱う。 */
export function useStoreSettings() {
  const [store, setStore] = useState<StoreSettings & { loading: boolean }>({ ...EMPTY_STORE, loading: true });
  useEffect(() => onSnapshot(doc(firebaseClient().db, "settings", "store"),
    snapshot => setStore({ ...storeSettingsOf(snapshot.data()), loading: false }), () => setStore({ ...EMPTY_STORE, loading: false })), []);
  return store;
}

/** 店舗ロゴ（settings/storeLogo）。preview は画面に出す白黒の PNG、raster は印刷する点。登録していなければ null。 */
export type StoreLogo = { raster: RasterImage; preview: string } | null;
export function useStoreLogo() {
  const [logo, setLogo] = useState<{ value: StoreLogo; loading: boolean }>({ value: null, loading: true });
  useEffect(() => onSnapshot(doc(firebaseClient().db, "settings", "storeLogo"),
    snapshot => { const data = snapshot.data(); setLogo({ value: data?.raster && data?.preview ? { raster: data.raster as RasterImage, preview: data.preview as string } : null, loading: false }); },
    () => setLogo({ value: null, loading: false })), []);
  return logo;
}
