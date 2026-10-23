"use client";
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";
import { EMPTY_STORE, storeSettingsOf, type StoreSettings } from "@/lib/store/domain";

/** 店舗の情報（settings/store）。読み込むまでは空で扱う。 */
export function useStoreSettings() {
  const [store, setStore] = useState<StoreSettings & { loading: boolean }>({ ...EMPTY_STORE, loading: true });
  useEffect(() => onSnapshot(doc(firebaseClient().db, "settings", "store"),
    snapshot => setStore({ ...storeSettingsOf(snapshot.data()), loading: false }), () => setStore({ ...EMPTY_STORE, loading: false })), []);
  return store;
}
