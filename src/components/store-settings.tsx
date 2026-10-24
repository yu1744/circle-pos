"use client";
import { Toast } from "./toast";
import { useEffect, useRef, useState } from "react";
import { Store } from "lucide-react";
import { useStoreSettings } from "@/hooks/use-store";
import { STORE_ADDRESS_LINES, storeFieldsSchema, type AppEnvironment } from "@/lib/store/domain";
import type { TaxMode } from "@/lib/orders/tax";
import { DEFAULT_PAYMENT_METHODS, PAYMENT_METHODS, type PaymentMethod } from "@/lib/store/payment-methods";
import { post } from "./session";
import { InfoButton } from "./manual-dialog";

type Form = { name: string; seller: string; address: string[]; url: string; tel: string; email: string; contact: string; registrationNumber: string; taxMode: TaxMode; poweredBy: boolean; poweredByMessage: string; receiptMessage: string; paymentMethods: PaymentMethod[]; environment: AppEnvironment };
const blankAddress = (lines: string[]) => Array.from({ length: STORE_ADDRESS_LINES }, (_, i) => lines[i] ?? "");

/**
 * 店舗の情報（レシート・領収書の発行者）。店名・住所などはリポジトリに置かず Firestore（settings/store）に持つ。
 * すべてのレシートに効くので、保存は既定では責任者だけができる（allowed。権限タブで切り替えられる。サーバーで確かめ、操作ログに残す）。
 */
export function StoreSettingsPanel({ staffToken, allowed, online, onChange }: { staffToken: string | null; allowed: boolean; online: boolean; onChange?: (draft: Form) => void }) {
  const store = useStoreSettings();
  const canEdit = online && !!staffToken && allowed && !store.loading;
  const reason = !staffToken ? "担当者を設定すると変えられます。" : !allowed ? "店舗の情報はすべてのレシートに効くため、責任者だけが変えられます。" : !online ? "オフラインのため保存できません。" : "";
  const [form, setForm] = useState<Form>({ name: "", seller: "", address: blankAddress([]), url: "", tel: "", email: "", contact: "", registrationNumber: "", taxMode: "inclusive", poweredBy: true, poweredByMessage: "", receiptMessage: "", paymentMethods: [...DEFAULT_PAYMENT_METHODS], environment: "live" });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const guard = useRef(false);
  // 入力していない間は、ほかの端末で変えた内容に追従する。
  useEffect(() => { if (!dirty && !store.loading) setForm({ name: store.name, seller: store.seller, address: blankAddress(store.address), url: store.url, tel: store.tel, email: store.email, contact: store.contact, registrationNumber: store.registrationNumber, taxMode: store.taxMode, poweredBy: store.poweredBy, poweredByMessage: store.poweredByMessage, receiptMessage: store.receiptMessage ?? "", paymentMethods: store.paymentMethods ?? [...DEFAULT_PAYMENT_METHODS], environment: store.environment ?? "live" }); },
    [store.loading, store.name, store.seller, store.address, store.url, store.tel, store.email, store.contact, store.registrationNumber, store.taxMode, store.poweredBy, store.poweredByMessage, store.receiptMessage, store.paymentMethods, store.environment, dirty]);
  // 入力中の内容を、レシートの見本に映す。
  useEffect(() => { onChange?.(form); }, [form, onChange]);
  const set = (patch: Partial<Form>) => { setForm({ ...form, ...patch }); setDirty(true); setMessage(""); };
  const parsed = storeFieldsSchema.safeParse(form);
  const problem = parsed.success ? "" : parsed.error.issues[0]?.message ?? "入力を確かめてください。";
  async function save() {
    if (guard.current || !parsed.success || !staffToken) return;
    guard.current = true; setBusy(true); setError(""); setMessage("");
    try { await post("/api/settings/store", { ...form, staffToken }); setDirty(false); setMessage("店舗の情報を保存しました。次に印刷するレシートから使います。"); }
    catch (e) { setError((e as Error).message); }
    finally { guard.current = false; setBusy(false); }
  }
  return <form className="management-panel device-panel store-panel" onSubmit={e => { e.preventDefault(); void save(); }}>
    <h2><Store size={20}/>店舗の情報<InfoButton manual="store" section="店舗の情報"/></h2>
    <p className="device-note">レシート・領収書の発行者として、末尾に印字します（画面から印刷する領収書にも使います）。登録番号は適格請求書発行事業者として登録しているときだけ入れてください。右の見本に、入力中の内容が映ります。</p>
    <fieldset disabled={!canEdit || busy} className="store-fields">
      {/* 3列：店名・電話・ホームページ／住所の3行／メール・担当・登録番号。 */}
      <label>店名（店舗の名前）<input value={form.name} maxLength={40} onChange={e => set({ name: e.target.value })} placeholder="例：模擬店 そらカフェ"/></label>
      <label>販売者名（団体・会社の名前・任意）<input value={form.seller} maxLength={40} onChange={e => set({ seller: e.target.value })} placeholder="例：〇〇高校 3年A組"/></label>
      <label>電話（任意）<input value={form.tel} maxLength={20} inputMode="tel" onChange={e => set({ tel: e.target.value.trim() })} placeholder="例：03-0000-0000"/></label>
      <label>ホームページ（任意・https）<input type="url" value={form.url} maxLength={200} onChange={e => set({ url: e.target.value.trim() })} placeholder="https://"/></label>
      {form.address.map((line, i) => <label key={i}>住所（{i + 1}行目{i > 0 ? "・任意" : ""}）<input value={line} maxLength={48} onChange={e => set({ address: form.address.map((value, n) => n === i ? e.target.value : value) })} placeholder={i === 0 ? "例：〒000-0000 東京都○○区○○1-2-3" : ""}/></label>)}
      <label>メール（任意）<input type="email" value={form.email} maxLength={100} inputMode="email" onChange={e => set({ email: e.target.value.trim() })} placeholder="例：shop@example.com"/></label>
      <label>担当（任意）<input value={form.contact} maxLength={40} onChange={e => set({ contact: e.target.value })} placeholder="例：模擬店係 山田"/></label>
      <label>登録番号（登録事業者のみ・任意）<input value={form.registrationNumber} maxLength={14} onChange={e => set({ registrationNumber: e.target.value.trim().toUpperCase() })} placeholder="T と13桁の数字"/></label>
      <label>消費税の表示（価格の登録）<select value={form.taxMode} onChange={e => set({ taxMode: e.target.value === "exclusive" ? "exclusive" : "inclusive" })}><option value="inclusive">内税（価格は税込で登録）</option><option value="exclusive">外税（価格は税抜で登録し、お会計で消費税を足す）</option></select>
        {form.taxMode !== store.taxMode && !store.loading && <small className="button-reason">切り替えると、メニュー管理で登録済みの価格はそのまま{form.taxMode === "exclusive" ? "税抜" : "税込"}の価格として扱われます。保存の前に価格を見直してください（受けた注文の金額は変わりません）。</small>}</label>
      <label>環境の表示<select value={form.environment} onChange={e => set({ environment: e.target.value === "dev" ? "dev" : "live" })}><option value="live">本番（表示しない）</option><option value="dev">開発環境（上部に「DEV・開発環境」を出す）</option></select>
        <small>この Firebase プロジェクトのすべての端末の上部バーに効きます。本番のプロジェクトでは「本番」のままにしてください。</small></label>
      <label className="checkbox store-powered-by"><input type="checkbox" checked={form.poweredBy} onChange={e => set({ poweredBy: e.target.checked })}/><span>開発者クレジット「Powered by SoLaLabs」を印字する（任意）<br/><small>SoLaLabsは開発者の所属団体です。よろしければ、レシート末尾への掲載にご協力ください。表示は必須ではありません。</small></span></label>
      <label className="store-powered-by-message">Powered by のメッセージ（任意・SoLaLabs のロゴの下に印字）<textarea value={form.poweredByMessage} maxLength={200} rows={3} disabled={!form.poweredBy} onChange={e => set({ poweredByMessage: e.target.value })} placeholder={"例：システム開発のご依頼は想空Labsへ"}/><small>200文字・4行まで。「Powered by SoLaLabs」を印字するときだけ入ります。</small></label>
      <label className="store-receipt-message">下部のメッセージ（任意）<textarea value={form.receiptMessage} rows={3} maxLength={300} onChange={e => set({ receiptMessage: e.target.value })} placeholder={"ご来店ありがとうございます。\nまたのお越しをお待ちしております。"}/><small>300文字・6行まで。番号札・レシートなどの下部に印字します。空欄なら印字しません。</small></label>
      <fieldset className="store-payment-methods"><legend>利用できる決済（番号札のアクセプタンスマーク）</legend>
        <p className="device-note">表示したい決済方法を選択してください。すべて外すとマークを印字しません。Square側の決済設定は変わりません。</p>
        <div className="store-payment-options">{PAYMENT_METHODS.map(([id, label]) => <label className="checkbox" key={id}><input type="checkbox" checked={form.paymentMethods.includes(id)} onChange={event => set({ paymentMethods: event.target.checked ? [...form.paymentMethods, id] : form.paymentMethods.filter(method => method !== id) })}/>{label}</label>)}</div>
      </fieldset>
    </fieldset>
    {problem && dirty && <p className="button-reason">{problem}</p>}
    {!canEdit && reason && <p className="button-reason">{reason}</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    {message && <Toast key={message} tone="success" onClose={() => setMessage("")} autoHide={6000}>{message}</Toast>}
    <button type="submit" className="device-action" disabled={!canEdit || busy || !dirty || !parsed.success}>{busy ? "保存しています…" : "店舗の情報を保存"}</button>
  </form>;
}
