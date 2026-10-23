"use client";
import { useRef, useState } from "react";
import { STOCK_MAX, soldOut, type StockChange } from "@/lib/products/domain";
import type { Product } from "@/types/order";
import { NumericInput } from "./keypad";
import { post } from "./session";

/** 残りわずかとして目立たせる残数。 */
export const LOW_STOCK = 5;
const QUICK = [-1, 1, 5, 10] as const;

/**
 * 残数（在庫）の変更。入荷で足す・数え直して入れる・制限なしにする。
 * サーバーが今の残数に足し引きするので、同時に入った注文で減った分を上書きしない。変更は操作ログに残る。
 */
export function StockEditor({ product, staffToken, allowed, enabled, onDone }: { product: Product; staffToken: string | null; allowed: boolean; enabled: boolean; onDone: (message: string) => void }) {
  const [add, setAdd] = useState(""); const [count, setCount] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const guard = useRef(false);
  const limited = typeof product.stock === "number";
  async function change(next: StockChange, done: (stock: number | null) => string) {
    if (guard.current || !staffToken) return;
    guard.current = true; setBusy(true); setError("");
    try {
      const result = await post<{ stock: number | null }>(`/api/products/${product.id}/stock`, { staffToken, change: next });
      setAdd(""); setCount(""); onDone(done(result.stock));
    } catch (e) { setError((e as Error).message); }
    finally { guard.current = false; setBusy(false); }
  }
  const after = (stock: number | null) => stock === null ? "残数の制限なし" : `残り ${stock}`;
  const disabled = !enabled || busy || !staffToken || !allowed;
  const addAmount = Number(add), setAmount = Number(count);
  return <div className="stock-editor">
    <div className="form-heading"><h2>{product.name}</h2></div>
    <p className={`stock-now ${!limited ? "" : product.stock === 0 ? "out" : (product.stock ?? 0) <= LOW_STOCK ? "low" : ""}`} role="status">
      {limited ? <><span>残り</span><strong>{product.stock}</strong></> : <strong className="unlimited">残数の制限なし</strong>}
      {soldOut(product) && <small>{product.stock === 0 ? "売り切れ（残数0）" : "売り切れ（販売状態）"}</small>}
    </p>
    {limited && <div className="stock-quick" role="group" aria-label="残数をすぐに足し引きする">
      {QUICK.map(amount => <button type="button" key={amount} className="secondary" disabled={disabled || (amount < 0 && product.stock === 0)} onClick={() => void change({ mode: "add", amount }, stock => `「${product.name}」を${amount > 0 ? `${amount}足しました` : `${-amount}減らしました`}（${after(stock)}）。`)}>{amount > 0 ? `+${amount}` : `−${-amount}`}</button>)}
    </div>}
    {limited && <form className="stock-row" onSubmit={e => { e.preventDefault(); if (addAmount > 0) void change({ mode: "add", amount: addAmount }, stock => `「${product.name}」に入荷 ${addAmount} を足しました（${after(stock)}）。`); }}>
      <label>入荷した数を足す<NumericInput label="入荷した数" value={add} onChange={setAdd} maxLength={5} placeholder="例：20"/></label>
      <button type="submit" disabled={disabled || !(addAmount > 0)}>足す</button>
    </form>}
    <form className="stock-row" onSubmit={e => { e.preventDefault(); if (count !== "" && setAmount <= STOCK_MAX) void change({ mode: "set", amount: setAmount }, stock => `「${product.name}」の残数を ${stock} にしました。`); }}>
      <label>{limited ? "数え直した残数にする" : "残数を入れる（数を数えて売る）"}<NumericInput label="残数" value={count} onChange={setCount} maxLength={5} placeholder="例：30"/></label>
      <button type="submit" disabled={disabled || count === ""}>{limited ? "この数にする" : "残数を入れる"}</button>
    </form>
    {limited && <button type="button" className="text-button" disabled={disabled} onClick={() => void change({ mode: "unlimited" }, () => `「${product.name}」の残数の制限をなくしました。`)}>残数の制限をなくす</button>}
    {!staffToken ? <p className="button-reason">担当者を設定すると変えられます。</p> : !allowed && <p className="button-reason">残数の変更は責任者だけができます。責任者のIDとパスに切り替えてください。</p>}
    {error && <p className="alert" role="alert">{error}</p>}
  </div>;
}
