"use client";
import { Store } from "lucide-react";
import { useStoreSettings } from "@/hooks/use-store";
import styles from "./store-brand.module.css";

/**
 * 上部バーの左上に出す店名（店舗情報の「店名」）。どの店の端末か、ひと目で分かるようにする。
 * 店名を入れていない・読めないときは何も出さない（右側の状態やボタンの場所を空けたままにする）。
 */
export function StoreBrand() {
  const store = useStoreSettings();
  if (!store.name) return null;
  return <span className={styles.brand} title={store.name}><Store size={20} aria-hidden="true"/><b>{store.name}</b></span>;
}
