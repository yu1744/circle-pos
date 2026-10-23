"use client";
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";
import { DEFAULT_PERMISSIONS, permissionsOf, type PermissionSettings } from "@/lib/permissions/domain";

/** 権限（settings/permissions）。読み込むまで・読めないときは既定（今までと同じ動き）で扱う。守りはサーバーにある。 */
export function usePermissionSettings() {
  const [state, setState] = useState<{ levels: PermissionSettings; loading: boolean }>({ levels: DEFAULT_PERMISSIONS, loading: true });
  useEffect(() => onSnapshot(doc(firebaseClient().db, "settings", "permissions"),
    snapshot => setState({ levels: permissionsOf(snapshot.data()), loading: false }), () => setState({ levels: DEFAULT_PERMISSIONS, loading: false })), []);
  return state;
}
