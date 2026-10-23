"use client";
import { useState } from "react";
import type { ProductOption } from "@/lib/products/options";
import { NumericInput } from "./keypad";

export function ProductOptionsEditor({ initial = [] }: { initial?: ProductOption[] }) {
  const [options, setOptions] = useState(() => initial.map(option => ({ ...option, amount: String(option.price) })));
  return <fieldset className="product-options-editor"><legend>オプション（注文時に1つ選択・任意）</legend>
    <p className="fine-print">チョコレートやホイップなどを登録できます。無料は0円、追加料金がある場合はその金額を入力してください（最大10件）。</p>
    <input type="hidden" name="options" value={JSON.stringify(options.map(({ id, name, amount }) => ({ id, name, price: amount === "" ? null : Number(amount) })))}/>
    {options.map(option => <div className="product-option-row" key={option.id}>
      <label>オプション名<input value={option.name} required maxLength={40} onChange={event => setOptions(list => list.map(item => item.id === option.id ? { ...item, name: event.target.value } : item))}/></label>
      <label>追加料金（円）<NumericInput label={`${option.name || "オプション"}の追加料金`} value={option.amount} maxLength={6} onChange={amount => setOptions(list => list.map(item => item.id === option.id ? { ...item, amount } : item))}/></label>
      <button type="button" className="secondary" aria-label={`${option.name || "オプション"}を外す`} onClick={() => setOptions(list => list.filter(item => item.id !== option.id))}>外す</button>
    </div>)}
    <button type="button" className="secondary" disabled={options.length >= 10} onClick={() => setOptions(list => [...list, { id: crypto.randomUUID(), name: "", price: 0, amount: "0" }])}>オプションを追加</button>
  </fieldset>;
}
