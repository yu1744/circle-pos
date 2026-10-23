"use client";
import { CheckCircle2, Circle } from "lucide-react";
import type { Product } from "@/types/order";
import { yen } from "./ui";
import styles from "./kiosk-options.module.css";

export function KioskOptions({ product, selectedId, onChange, priceOf }: {
  product: Product; selectedId: string; onChange: (id: string) => void; priceOf: (extra: number) => number;
}) {
  const options = [{ id: "", name: "なし（追加料金なし）", price: 0 }, ...(product.options ?? [])];
  const selected = options.find(option => option.id === selectedId) ?? options[0];
  return <div className={styles.picker}>
    <div className={styles.intro}><p>お好みのオプションにタッチしてください。</p><span>1つ選択</span></div>
    <div className={styles.choices} role="radiogroup" aria-label="商品オプション">
      {options.map(option => {
        const checked = selectedId === option.id;
        const Icon = checked ? CheckCircle2 : Circle;
        return <label className={`${styles.choice} ${checked ? styles.selected : ""} ${!option.id ? styles.none : ""}`} key={option.id}>
          <input type="radio" name="kiosk-option" value={option.id} checked={checked} onChange={() => onChange(option.id)}/>
          <Icon size={28} aria-hidden="true"/>
          <span className={styles.name}>{option.name}<small>{checked ? "選択中" : "タッチして選択"}</small></span>
          <b className={styles.price}>{option.price ? `＋${yen(priceOf(option.price) - priceOf(0))}` : option.id ? "無料" : "追加 ¥0"}</b>
        </label>;
      })}
    </div>
    <div className={styles.summary}><div><span>選んだオプション</span><strong>{selected.name}</strong></div><div><span>1点の価格（税込）</span><strong>{yen(priceOf(selected.price))}</strong></div></div>
  </div>;
}
