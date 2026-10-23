"use client";
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";
import { EMPTY_STORE, storeSettingsOf, type StoreSettings } from "@/lib/store/domain";
import { validLogo, type RasterImage } from "@/lib/printer/raster";

/** 店舗の情報（settings/store）。読み込むまでは空で扱う。 */
export function useStoreSettings() {
  const [store, setStore] = useState<StoreSettings & { loading: boolean }>({ ...EMPTY_STORE, loading: true });
  useEffect(() => onSnapshot(doc(firebaseClient().db, "settings", "store"),
    snapshot => setStore({ ...storeSettingsOf(snapshot.data()), loading: false }), () => setStore({ ...EMPTY_STORE, loading: false })), []);
  return store;
}

/** 店舗ロゴ（settings/storeLogo）。印刷する白黒の点（画面ではこれをそのまま描く）。登録していなければ null。 */
export type StoreLogo = RasterImage | null;
export function useStoreLogo() {
  const [logo, setLogo] = useState<{ value: StoreLogo; loading: boolean }>({ value: null, loading: true });
  useEffect(() => onSnapshot(doc(firebaseClient().db, "settings", "storeLogo"),
    snapshot => { const raster = snapshot.data()?.raster as RasterImage | null | undefined; setLogo({ value: raster && validLogo(raster) ? raster : null, loading: false }); },
    () => setLogo({ value: null, loading: false })), []);
  return logo;
}
