"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useLive, useOnline } from "@/hooks/use-live";
import { productSchema, soldOut } from "@/lib/products/domain";
import type { Product } from "@/types/order";
import { post } from "./session";
import { LiveStatus, yen } from "./ui";

const blank = (): Product => ({ id: crypto.randomUUID(), name: "", price: 400, category: "", imageUrl: "", sortOrder: 0, isAvailable: true, isHidden: false, revision: 0, stock: null });
const stockLabel = (p: Product) => typeof p.stock === "number" ? `残り ${p.stock}` : "残数制限なし";
export function MenuManager() {
  const live = useLive("products");
  const online = useOnline();
  const [selected, setSelected] = useState<Product | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const guard = useRef(false);
  const [filter, setFilter] = useState("");
  return <>
    <nav className="management-nav"><Link href="/cashier">受付・会計</Link><Link href="/sales">売上管理へ</Link></nav>
    <p className="notice">変更は保存後に注文画面へ反映されます。過去の注文の商品名・価格は変わりません。</p>
    <LiveStatus {...live}/>
    {message && <p className="success-message" role="status">{message}</p>}
    <div className="management-layout"><section className="management-panel">
      <div className="section-title"><h2>登録商品（{live.data.length}件）</h2><button disabled={busy || !live.fresh || !online} onClick={() => { setSelected(blank()); setError(""); setMessage(""); }}>商品を追加</button></div>
      <label>商品名・カテゴリで検索<input value={filter} onChange={e => setFilter(e.target.value)}/></label>
      <div className="management-products">{live.data.filter(p => `${p.name} ${p.category ?? ""}`.includes(filter)).map(p => <button className={`management-product ${selected?.id === p.id ? "selected" : ""}`} key={p.id} disabled={busy} onClick={() => { setSelected({ ...p }); setError(""); setMessage(""); }}><span><strong>{p.name}</strong><small>{p.category || "未分類"} · 表示順 {p.sortOrder} · {stockLabel(p)}</small></span><span>{yen(p.price)}<small>{p.isHidden ? "販売停止（非表示）" : soldOut(p) ? "売り切れ" : "販売中"}</small></span></button>)}</div>
      {!live.loading && !live.data.length && <p className="empty">「商品を追加」からメニューを登録してください。</p>}
    </section><section className="management-panel">
      {!selected ? <p className="empty">編集する商品を選択してください。</p> : <form key={selected.id + ":" + (selected.revision ?? 0)} className="management-form" onSubmit={async e => {
        e.preventDefault(); if (guard.current) return;
        const form = new FormData(e.currentTarget);
        const parsed = productSchema.safeParse({ name: form.get("name"), price: Number(form.get("price")), category: form.get("category"), imageUrl: form.get("imageUrl"), sortOrder: Number(form.get("sortOrder")), isAvailable: form.get("availability") === "available", isHidden: form.get("availability") === "hidden", revision: selected.revision ?? 0,
          stock: String(form.get("stock") ?? "").trim() === "" ? null : Number(form.get("stock")), stockBase: selected.stock ?? null });
        if (!parsed.success) { setError("商品名、整数の価格・表示順・残数、HTTPSの画像URLを確認してください。"); return; }
        guard.current = true; setBusy(true); setError(""); setMessage("");
        try { await post(`/api/products/${selected.id}`, parsed.data); setSelected(null); setMessage("商品を保存しました。"); }
        catch (e) { setError((e as Error).message); }
        finally { guard.current = false; setBusy(false); }
      }}>
        <h2>{live.data.some(p => p.id === selected.id) ? "商品を編集" : "商品を追加"}</h2>
        <fieldset disabled={busy}>
          <label>商品名<input name="name" defaultValue={selected.name} required maxLength={100}/></label>
          <label>税込価格（円）<input name="price" type="number" defaultValue={selected.price} required min={1} max={100000} step={1}/></label>
          <label>カテゴリ<input name="category" defaultValue={selected.category ?? ""} maxLength={50} list="menu-categories"/></label>
          <datalist id="menu-categories">{[...new Set(live.data.map(p => p.category).filter(Boolean))].map(c => <option key={c} value={c}/>)}</datalist>
          <label>残数（空欄で制限なし）<input name="stock" type="number" defaultValue={selected.stock ?? ""} min={0} max={100000} step={1} placeholder="制限なし"/></label>
          {typeof selected.stock === "number" && <p className="fine-print">開いた時点の残数です。編集中に注文が入って減った分は、残数を変えずに保存すればそのまま残ります。</p>}
          <label>表示順（小さい順）<input name="sortOrder" type="number" defaultValue={selected.sortOrder} required min={0} max={100000} step={1}/></label>
          <label>画像URL（任意・HTTPS）<input name="imageUrl" type="url" defaultValue={selected.imageUrl ?? ""} maxLength={2048}/></label>
          <label>販売状態<select name="availability" defaultValue={selected.isHidden ? "hidden" : selected.isAvailable ? "available" : "soldout"}><option value="available">販売中</option><option value="soldout">売り切れ（注文画面に表示）</option><option value="hidden">販売停止（注文画面から非表示）</option></select></label>
        </fieldset>
        {error && <p className="alert" role="alert">{error}</p>}
        <button type="submit" disabled={busy || !live.fresh || !online}>{busy ? "保存しています…" : "商品を保存"}</button>
      </form>}
    </section></div>
  </>;
}
