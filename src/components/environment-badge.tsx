"use client";
import { useStoreSettings } from "@/hooks/use-store";

/** 店舗の情報の「環境の表示」が dev のときだけ出す（Firestore の settings/store。未設定・読み込み中は live として扱う）。 */
export function EnvironmentBadge() {
  const store = useStoreSettings();
  if (store.environment !== "dev") return null;
  return <span className="environment-badge" aria-label="開発環境">DEV・開発環境</span>;
}
