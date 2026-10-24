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
import { cartLineKey } from "@/lib/products/options";
import styles from "./order-edit.module.css";

type Line = { productId: string; optionId?: string; name: string; price: number; quantity: number };

/**
 * 受付・会計で、未会計の注文の品目を変える（数量の増減・削除・追加）。
 * 割引・クーポンは外れる（券は未使用に戻る）こと、調理完了の注文に足すと調理待ちに戻ることを、確定の前に知らせる。
 */
export function OrderEditDialog({ order, open, staffToken, enabled, onClose, onSaved }: { order: Order; open: boolean; staffToken: string | null; enabled: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const products = useLive("products");
  const paidItems = order.items.filter(item => !item.rewardCouponCode);
  const gifts = order.items.filter(item => item.rewardCouponCode);
  const [lines, setLines] = useState<Line[]>(() => paidItems.map(i => ({ productId: i.productId, ...(i.optionId ? { optionId: i.optionId } : {}), name: i.name, price: i.price, quantity: i.quantity })));
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const guard = useRef(false);
  const original = new Map(paidItems.map(i => [cartLineKey(i), i.quantity]));
  const change = (productId: string, delta: number) => setLines(list => list.map(l => cartLineKey(l) === productId ? { ...l, quantity: Math.min(MAX_QUANTITY, Math.max(1, l.quantity + delta)) } : l));
  const remove = (productId: string) => setLines(list => list.filter(l => cartLineKey(l) !== productId));
  const addable = products.data.filter(p => !p.isHidden && !soldOut(p)).flatMap(p => [{ productId: p.id, name: p.name, price: unitPrice(p) }, ...(p.options ?? []).map(option => ({ productId: p.id, optionId: option.id, name: `${p.name}（${option.name}）`, price: unitPrice(p) + option.price }))]).filter(choice => !lines.some(line => cartLineKey(line) === cartLineKey(choice)));
  // 変更後の合計は、サーバーと同じ計算（外税の注文は税率ごとに消費税を足す）で見せる。税率は注文の品目か、足した商品から取る。
  const rateFor = (productId: string) => rateOf(order.items.find(i => i.productId === productId) ?? products.data.find(p => p.id === productId) ?? {});
  const total = orderAmounts(lines.map(l => ({ productId: l.productId, name: l.name, price: l.price, quantity: l.quantity, taxRate: rateFor(l.productId) })), 0, order.taxMode).total;
  const changed = lines.length !== paidItems.length || lines.some(l => original.get(cartLineKey(l)) !== l.quantity);
  const increased = lines.some(l => l.quantity > (original.get(cartLineKey(l)) ?? 0));
  async function save() {
    if (guard.current || !staffToken || !changed || !lines.length) return;
    guard.current = true; setBusy(true); setError("");
    try {
      const result = await post<{ totalAmount: number; discountRemoved?: boolean; backToKitchen?: boolean }>(`/api/orders/${order.id}/edit`, { staffToken, items: lines.map(l => ({ productId: l.productId, ...(l.optionId ? { optionId: l.optionId } : {}), quantity: l.quantity })) });
      onSaved(`${order.callNumber} の注文を変更しました。お会計は ${yen(result.totalAmount)} です。${result.discountRemoved ? "割引・クーポンは外れました。" : ""}${result.backToKitchen ? "厨房の調理待ちに戻しました。" : ""}`);
    } catch (e) { setError((e as Error).message); }
    finally { guard.current = false; setBusy(false); }
  }
  return <ConfirmDialog open={open} title={`${order.callNumber} の注文を編集`} confirmLabel={busy ? "変更しています…" : "この内容に変更する"} busy={busy} confirmDisabled={!enabled || !staffToken || !changed || !lines.length} onCancel={onClose} onConfirm={() => void save()}>
    <ul className={styles.lines}>{lines.map(l => <li key={cartLineKey(l)}>
      <span className={styles.name}>{l.name}<small>{yen(l.price)}</small></span>
      <span className={styles.stepper}>
        <button type="button" className="secondary" aria-label={`${l.name}を1つ減らす`} disabled={l.quantity <= 1} onClick={() => change(cartLineKey(l), -1)}><Minus size={18}/></button>
        <b aria-label={`${l.name}の数量`}>{l.quantity}</b>
        <button type="button" className="secondary" aria-label={`${l.name}を1つ増やす`} disabled={l.quantity >= MAX_QUANTITY} onClick={() => change(cartLineKey(l), 1)}><Plus size={18}/></button>
      </span>
      <b className={styles.amount}>{yen(l.price * l.quantity)}</b>
      <button type="button" className={`secondary ${styles.remove}`} aria-label={`${l.name}を消す`} disabled={lines.length <= 1} onClick={() => remove(cartLineKey(l))}><Trash2 size={18}/></button>
    </li>)}</ul>
    {addable.length > 0 && <label className={styles.add}>商品を足す<select value="" onChange={e => { const choice = addable.find(choice => cartLineKey(choice) === e.target.value); if (choice) setLines(list => [...list, { ...choice, quantity: 1 }]); }}>
      <option value="">選んでください</option>{addable.map(p => <option key={cartLineKey(p)} value={cartLineKey(p)}>{p.name}（{yen(p.price)}）</option>)}
    </select></label>}
    <p className={styles.total}>変更後の合計 <b>{yen(total)}</b>{total !== order.totalAmount && <small>（いま {yen(order.totalAmount)}）</small>}</p>
    {gifts.length > 0 && <p className="button-reason">無料商品券の品目（{gifts.map(item => item.name).join("・")}）は、無料のまま残ります。</p>}
    {(order.discountAmount ?? 0) > 0 && <p className="button-reason">変更すると、割引・クーポン（{order.discountReason || "割引"}）は外れます。クーポンの券は未使用に戻ります。必要なら、もう一度付けてください。</p>}
    {increased && order.kitchenStatus === "ready" && <p className="button-reason">調理完了の注文に品目を足すので、厨房の調理待ちに戻ります（呼出表示も「調理中」に戻ります）。</p>}
    {!lines.length && <p className="button-reason">品目を1つ以上残してください。全部取り消すときは「キャンセル」を使ってください。</p>}
    {error && <p className="alert" role="alert">{error}</p>}
  </ConfirmDialog>;
}
