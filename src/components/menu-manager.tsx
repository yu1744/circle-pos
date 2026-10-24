"use client";
import { useRef, useState } from "react";
import { useLive, useOnline } from "@/hooks/use-live";
import { usePermissions } from "@/hooks/use-permissions";
import { productSchema, salePriceOf, soldOut } from "@/lib/products/domain";
import { DEFAULT_TAX_RATE } from "@/lib/orders/tax";
import type { Product } from "@/types/order";
import { post } from "./session";
import { LiveStatus, yen } from "./ui";
import { CashierNav } from "./section-nav";
import { Keypad, NumericInput, useKeypadEnabled } from "./keypad";
import { Pager } from "./pager";
import { usePaging } from "@/hooks/use-paging";
import { RecommendationSettings } from "./recommendation-settings";
import { StockEditor } from "./stock-editor";
import { Toast } from "./toast";
import { ProductOptionsEditor } from "./product-options";
import { ProductImage } from "./product-image";
import { ProductPrice } from "./product-price";
import { InfoButton } from "./manual-dialog";
import { useStoreSettings } from "@/hooks/use-store";

/** テンキーで入力する数字欄。フォームは FormData で読むので、値は hidden の入力にも写す。 */
function NumericField({ name, label, defaultValue, maxLength = 6, placeholder }: { name: string; label: string; defaultValue: number | null | undefined; maxLength?: number; placeholder?: string }) {
  const [value, setValue] = useState(defaultValue === null || defaultValue === undefined ? "" : String(defaultValue));
  return <label>{label}<NumericInput label={label} value={value} onChange={setValue} maxLength={maxLength} placeholder={placeholder}/><input type="hidden" name={name} value={value}/></label>;
}
const PRODUCT_ROW_HEIGHT = 76;

const blank = (): Product => ({ id: crypto.randomUUID(), name: "", price: 400, category: "", imageUrl: "", sortOrder: 0, isAvailable: true, isHidden: false, revision: 0, stock: null, salePrice: null });
const stockLabel = (p: Product) => typeof p.stock === "number" ? `残り ${p.stock}` : "残数制限なし";
export function MenuManager() {
  const live = useLive("products");
  // 商品の編集と残数の変更は、権限タブの設定に合わせて押せるかを決める（守りはサーバー）。
  const { staff, can } = usePermissions();
  // 外税の店舗では、価格は税抜で登録する（お客様の画面とお会計で消費税を足す）。
  const { taxMode } = useStoreSettings();
  const canEdit = can("menuEdit");
  const online = useOnline();
  const [selected, setSelected] = useState<Product | null>(null);
  // 編集画面を開いた回数。フォームはこれで作り直す（画像の保存で版が進んでも、書きかけの入力を消さないため revision では作り直さない）。
  const [opened, setOpened] = useState(0);
  const open = (p: Product) => { setSelected(p); setOpened(n => n + 1); setError(""); setMessage(""); };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const guard = useRef(false);
  const [filter, setFilter] = useState("");
  // 「残数（在庫）」では、右側を残数の変更だけにする（入荷・数え直しを、商品の編集と分けてすばやく行う）。
  const [mode, setMode] = useState<"edit" | "stock" | "recommendations">("edit");
  const products = live.data.filter(p => `${p.name} ${p.category ?? ""}`.includes(filter));
  const paging = usePaging(products, { itemHeight: PRODUCT_ROW_HEIGHT }, filter);
  const keypad = useKeypadEnabled();
  // 売り切れの切り替えは営業中にいちばん多い操作なので、商品を選んだらすぐ1回で保存できるようにする。
  // ほかの項目は保存済み（最新）の値のまま送る。フォームで書きかけた内容は使わない。
  const saved = selected && live.data.find(p => p.id === selected.id);
  const canToggle = !!saved && !saved.isHidden && !(saved.isAvailable && saved.stock === 0);
  async function toggleSoldOut(p: Product) {
    if (guard.current) return;
    guard.current = true; setBusy(true); setError(""); setMessage("");
    try {
      const data = productSchema.parse({ name: p.name, price: p.price, category: p.category ?? "", imageUrl: p.imageUrl ?? "", sortOrder: p.sortOrder, isAvailable: !p.isAvailable, isHidden: p.isHidden, revision: p.revision ?? 0, taxRate: p.taxRate ?? DEFAULT_TAX_RATE, couponExcluded: p.couponExcluded ?? false, requiresCooking: p.requiresCooking !== false, options: p.options ?? [] });
      await post(`/api/products/${p.id}`, { ...data, staffToken: staff?.token });
      setSelected(null); setMessage(`「${p.name}」を${p.isAvailable ? "売り切れ" : "販売中"}にしました。`);
    } catch (e) { setError((e as Error).message); }
    finally { guard.current = false; setBusy(false); }
  }
  const modeTabs = (<div className="segmented menu-mode" role="radiogroup" aria-label="メニュー管理の表示">{([["edit", "商品の編集"], ["stock", "残数（在庫）"], ["recommendations", "おすすめ設定"]] as const).map(([key, label]) => <button type="button" key={key} role="radio" aria-checked={mode === key} className={mode === key ? "" : "secondary"} onClick={() => { setMode(key); setError(""); setMessage(""); if (key === "stock" && selected && !saved) setSelected(null); }}>{label}</button>)}</div>);
  if (mode === "recommendations") return <><CashierNav/>{modeTabs}<RecommendationSettings products={live.data} token={staff?.token} allowed={canEdit} online={online && live.fresh}/></>;
  return <><CashierNav/>
    <div className={keypad ? "keypad-layout" : ""}><div className="keypad-layout-main">
    <LiveStatus {...live} loadingMessage="商品データを読み込んでいます…"/>
    {message && <Toast key={message} tone="success" onClose={() => setMessage("")} autoHide={6000}>{message}</Toast>}
    {modeTabs}
    <div className="management-layout"><section className="management-panel">
      <div className="section-title"><h2>登録商品（{live.data.length}件）</h2>{mode === "edit" && <button disabled={busy || !live.fresh || !online} onClick={() => open(blank())}>商品を追加</button>}</div>
      <label>商品名・カテゴリで検索<input value={filter} onChange={e => setFilter(e.target.value)}/></label>
      <div className="management-products paged" ref={paging.ref}>{paging.visible.map(p => <button className={`management-product ${selected?.id === p.id ? "selected" : ""}`} key={p.id} disabled={busy} onClick={() => open({ ...p })}><span><strong>{p.name}</strong><small>{p.category || "未分類"} · 税率{p.taxRate ?? DEFAULT_TAX_RATE}% · 表示順 {p.sortOrder} · {stockLabel(p)} · {p.requiresCooking === false ? "調理なし" : "調理あり"}{p.couponExcluded && " · クーポン対象外"}</small></span><span>{salePriceOf(p) === null ? yen(p.price) : <ProductPrice product={p}/>}<small>{p.isHidden ? "販売停止（非表示）" : soldOut(p) ? "売り切れ" : "販売中"}</small></span></button>)}</div>
      {products.length > 0 && <Pager page={paging.page} pageCount={paging.pageCount} onPrev={paging.prev} onNext={paging.next}/>}
      {!live.loading && !live.data.length && <p className="empty">「商品を追加」からメニューを登録してください。</p>}
    </section><section className="management-panel">
      {mode === "stock" ? (saved ? <StockEditor key={saved.id} product={saved} staffToken={staff?.token ?? null} allowed={can("menuStock")} enabled={live.fresh && online} onDone={setMessage}/> : <p className="empty">残数を変える商品を選択してください。</p>)
      : !selected ? <p className="empty">編集する商品を選択してください。</p> : <form key={selected.id + ":" + opened} className="management-form" onSubmit={async e => {
        e.preventDefault(); if (guard.current) return;
        const form = new FormData(e.currentTarget);
        const parsed = productSchema.safeParse({ name: form.get("name"), price: Number(form.get("price")), category: form.get("category"), imageUrl: selected.imageUrl ?? "", sortOrder: Number(form.get("sortOrder")), isAvailable: form.get("availability") === "available", isHidden: form.get("availability") === "hidden", revision: selected.revision ?? 0, taxRate: Number(form.get("taxRate")) === 10 ? 10 : 8,
          couponExcluded: form.get("couponExcluded") === "on",
          requiresCooking: form.get("requiresCooking") !== "false",
          options: JSON.parse(String(form.get("options") || "[]")),
          // セール価格は、空欄で前もセールでなければ送らない（セールを使わない商品に項目を増やさない）。空欄で前にセールがあれば null で外す。
          salePrice: String(form.get("salePrice") ?? "").trim() === "" ? (selected.salePrice == null ? undefined : null) : Number(form.get("salePrice")),
          stock: String(form.get("stock") ?? "").trim() === "" ? null : Number(form.get("stock")), stockBase: selected.stock ?? null });
        if (!parsed.success) { setError(parsed.error.issues.some(i => i.path[0] === "salePrice") ? "セール価格は、税込価格より安い整数にしてください（セールをやめるときは空欄）。" : "商品名、整数の価格・表示順・残数を確認してください。"); return; }
        guard.current = true; setBusy(true); setError(""); setMessage("");
        try { await post(`/api/products/${selected.id}`, { ...parsed.data, staffToken: staff?.token }); setSelected(null); setMessage("商品を保存しました。"); }
        catch (e) { setError((e as Error).message); }
        finally { guard.current = false; setBusy(false); }
      }}>
        <div className="form-heading"><h2>{saved ? "商品を編集" : "商品を追加"}<InfoButton manual="menu" section="商品の登録・編集"/></h2>{saved && canToggle && <button type="button" className={saved.isAvailable ? "secondary danger" : "secondary"} disabled={busy || !live.fresh || !online || !canEdit} onClick={() => void toggleSoldOut(saved)}>{saved.isAvailable ? "売り切れにする" : "販売を再開する"}</button>}</div>
        <fieldset disabled={busy}>
          <label>商品名<input name="name" defaultValue={selected.name} required maxLength={100}/></label>
          <NumericField name="price" label={taxMode === "exclusive" ? "税抜価格（円）" : "税込価格（円）"} defaultValue={selected.price}/>
          <NumericField name="salePrice" label="セール価格（円・空欄でなし）" defaultValue={selected.salePrice} placeholder="なし"/>
          <label>カテゴリ<input name="category" defaultValue={selected.category ?? ""} maxLength={50} list="menu-categories"/></label>
          <datalist id="menu-categories">{[...new Set(live.data.map(p => p.category).filter(Boolean))].map(c => <option key={c} value={c}/>)}</datalist>
          <NumericField name="stock" label="残数（空欄で制限なし）" defaultValue={selected.stock} placeholder="制限なし"/>
          <NumericField name="sortOrder" label="表示順（小さい順）" defaultValue={selected.sortOrder}/>
          <label>消費税率<select name="taxRate" defaultValue={String(selected.taxRate ?? DEFAULT_TAX_RATE)}><option value="8">8%（軽減税率）</option><option value="10">10%（標準税率）</option></select></label>
          <label>調理の有無<select name="requiresCooking" defaultValue={selected.requiresCooking === false ? "false" : "true"}><option value="true">調理あり</option><option value="false">調理なし（飲料など・レジで受け渡し）</option></select></label>
          <ProductOptionsEditor initial={selected.options}/>
          <p className="info-note">調理なしの商品だけの注文は、注文後すぐに呼び出します。</p>
          <label>販売状態<select name="availability" defaultValue={selected.isHidden ? "hidden" : selected.isAvailable ? "available" : "soldout"}><option value="available">販売中</option><option value="soldout">売り切れ（注文画面に表示）</option><option value="hidden">販売停止（注文画面から非表示）</option></select></label>
          <label className="checkbox"><input type="checkbox" name="couponExcluded" defaultChecked={!!selected.couponExcluded}/>クーポンの対象外（クーポンを使っても、この商品の分は割り引かない）</label>
        </fieldset>
        <ProductImage productId={selected.id} imageUrl={selected.imageUrl ?? ""} revision={selected.revision ?? 0} saved={!!saved} staffToken={staff?.token ?? null} enabled={live.fresh && online && !busy && canEdit}
          onChanged={value => setSelected(current => current?.id === selected.id ? { ...current, ...value } : current)}/>
        {error && <p className="alert" role="alert">{error}</p>}
        {staff && !canEdit && <p className="button-reason">商品の編集は責任者だけができます。責任者のIDとパスに切り替えてください。</p>}
        <button type="submit" disabled={busy || !live.fresh || !online || !canEdit}>{busy ? "保存しています…" : "商品を保存"}</button>
      </form>}
    </section></div>
  </div>{keypad && <aside className="keypad-dock"><Keypad><MenuInfo products={live.data}/></Keypad></aside>}</div></>;
}

/** テンキーの上に出す、販売状況の要注意（売り切れ・残りわずか）。 */
function MenuInfo({ products }: { products: Product[] }) {
  const visible = products.filter(p => !p.isHidden);
  const out = visible.filter(soldOut);
  const low = visible.filter(p => !soldOut(p) && typeof p.stock === "number" && p.stock <= 5).sort((a, b) => (a.stock ?? 0) - (b.stock ?? 0));
  return <>
    <h3>販売状況</h3>
    <dl className="info-list">
      <div><dt>販売中</dt><dd>{visible.length - out.length}品</dd></div>
      <div className={out.length ? "warn" : ""}><dt>売り切れ</dt><dd>{out.length}品</dd></div>
      <div className={low.length ? "warn" : ""}><dt>残りわずか（5以下）</dt><dd>{low.length}品</dd></div>
    </dl>
    {low.length > 0 && <dl className="info-list">{low.slice(0, 5).map(p => <div key={p.id}><dt>{p.name}</dt><dd>残り{p.stock}</dd></div>)}</dl>}
    {out.length > 0 && <p className="info-note">売り切れ：{out.slice(0, 6).map(p => p.name).join("・")}{out.length > 6 ? " ほか" : ""}</p>}
  </>;
}
