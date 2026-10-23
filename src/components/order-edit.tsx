"use client";
import { useRef, useState } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useLive } from "@/hooks/use-live";
import { soldOut, unitPrice } from "@/lib/products/domain";
import { MAX_QUANTITY } from "@/lib/orders/edit";
import type { Order } from "@/types/order";
import { post } from "./session";
import { ConfirmDialog, yen } from "./ui";
import { orderAmounts, rateOf } from "@/lib/orders/tax";
import styles from "./order-edit.module.css";

type Line = { productId: string; name: string; price: number; quantity: number };

/**
 * 受付・会計で、未会計の注文の品目を変える（数量の増減・削除・追加）。
 * 割引・クーポンは外れる（券は未使用に戻る）こと、調理完了の注文に足すと調理待ちに戻ることを、確定の前に知らせる。
 */
export function OrderEditDialog({ order, open, staffToken, enabled, onClose, onSaved }: { order: Order; open: boolean; staffToken: string | null; enabled: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const products = useLive("products");
  const [lines, setLines] = useState<Line[]>(() => order.items.map(i => ({ productId: i.productId, name: i.name, price: i.price, quantity: i.quantity })));
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const guard = useRef(false);
  const original = new Map(order.items.map(i => [i.productId, i.quantity]));
  const change = (productId: string, delta: number) => setLines(list => list.map(l => l.productId === productId ? { ...l, quantity: Math.min(MAX_QUANTITY, Math.max(1, l.quantity + delta)) } : l));
  const remove = (productId: string) => setLines(list => list.filter(l => l.productId !== productId));
  const addable = products.data.filter(p => !p.isHidden && !soldOut(p) && !lines.some(l => l.productId === p.id));
  // 変更後の合計は、サーバーと同じ計算（外税の注文は税率ごとに消費税を足す）で見せる。税率は注文の品目か、足した商品から取る。
  const rateFor = (productId: string) => rateOf(order.items.find(i => i.productId === productId) ?? products.data.find(p => p.id === productId) ?? {});
  const total = orderAmounts(lines.map(l => ({ productId: l.productId, name: l.name, price: l.price, quantity: l.quantity, taxRate: rateFor(l.productId) })), 0, order.taxMode).total;
  const changed = lines.length !== order.items.length || lines.some(l => original.get(l.productId) !== l.quantity);
  const increased = lines.some(l => l.quantity > (original.get(l.productId) ?? 0));
  async function save() {
    if (guard.current || !staffToken || !changed || !lines.length) return;
    guard.current = true; setBusy(true); setError("");
    try {
      const result = await post<{ totalAmount: number; discountRemoved?: boolean; backToKitchen?: boolean }>(`/api/orders/${order.id}/edit`, { staffToken, items: lines.map(l => ({ productId: l.productId, quantity: l.quantity })) });
      onSaved(`${order.callNumber} の注文を変更しました。お会計は ${yen(result.totalAmount)} です。${result.discountRemoved ? "割引・クーポンは外れました。" : ""}${result.backToKitchen ? "厨房の調理待ちに戻しました。" : ""}`);
    } catch (e) { setError((e as Error).message); }
    finally { guard.current = false; setBusy(false); }
  }
  return <ConfirmDialog open={open} title={`${order.callNumber} の注文を編集`} confirmLabel={busy ? "変更しています…" : "この内容に変更する"} busy={busy} confirmDisabled={!enabled || !staffToken || !changed || !lines.length} onCancel={onClose} onConfirm={() => void save()}>
    <ul className={styles.lines}>{lines.map(l => <li key={l.productId}>
      <span className={styles.name}>{l.name}<small>{yen(l.price)}</small></span>
      <span className={styles.stepper}>
        <button type="button" className="secondary" aria-label={`${l.name}を1つ減らす`} disabled={l.quantity <= 1} onClick={() => change(l.productId, -1)}><Minus size={18}/></button>
        <b aria-label={`${l.name}の数量`}>{l.quantity}</b>
        <button type="button" className="secondary" aria-label={`${l.name}を1つ増やす`} disabled={l.quantity >= MAX_QUANTITY} onClick={() => change(l.productId, 1)}><Plus size={18}/></button>
      </span>
      <b className={styles.amount}>{yen(l.price * l.quantity)}</b>
      <button type="button" className={`secondary ${styles.remove}`} aria-label={`${l.name}を消す`} disabled={lines.length <= 1} onClick={() => remove(l.productId)}><Trash2 size={18}/></button>
    </li>)}</ul>
    {addable.length > 0 && <label className={styles.add}>商品を足す<select value="" onChange={e => { const p = products.data.find(x => x.id === e.target.value); if (p) setLines(list => [...list, { productId: p.id, name: p.name, price: unitPrice(p), quantity: 1 }]); }}>
      <option value="">選んでください</option>{addable.map(p => <option key={p.id} value={p.id}>{p.name}（{yen(unitPrice(p))}）</option>)}
    </select></label>}
    <p className={styles.total}>変更後の合計 <b>{yen(total)}</b>{total !== order.totalAmount && <small>（いま {yen(order.totalAmount)}）</small>}</p>
    {(order.discountAmount ?? 0) > 0 && <p className="button-reason">変更すると、割引・クーポン（{order.discountReason || "割引"}）は外れます。クーポンの券は未使用に戻ります。必要なら、もう一度付けてください。</p>}
    {increased && order.kitchenStatus === "ready" && <p className="button-reason">調理完了の注文に品目を足すので、厨房の調理待ちに戻ります（呼出表示も「調理中」に戻ります）。</p>}
    {!lines.length && <p className="button-reason">品目を1つ以上残してください。全部取り消すときは「キャンセル」を使ってください。</p>}
    {error && <p className="alert" role="alert">{error}</p>}
  </ConfirmDialog>;
}
