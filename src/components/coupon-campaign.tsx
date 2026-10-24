"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Gift } from "lucide-react";
import { useLive } from "@/hooks/use-live";
import { useCouponCampaign } from "@/hooks/use-coupon-campaign";
import { DEFAULT_CAMPAIGN, campaignConditionText, campaignRemaining, campaignRules, campaignSettingsSchema, type CampaignRule, type CampaignSettings, type CouponCampaign } from "@/lib/coupons/campaign";
import { couponLabel } from "@/lib/coupons/domain";
import { NumericInput } from "./keypad";
import { post } from "./session";
import { Toast } from "./toast";
import { InfoButton } from "./manual-dialog";
import { ConfirmDialog } from "./ui";
import styles from "./coupon-campaign.module.css";

type Draft = { enabled: boolean; minTotal: string; productIds: string[]; minQuantity: string; type: "amount" | "percent"; value: string; maxDiscount: string; minSubtotal: string; validDays: string; note: string; limit: string };
const toDraft = (c: CouponCampaign): Draft => ({
  enabled: c.enabled, minTotal: c.minTotal ? String(c.minTotal) : "", productIds: c.productIds, minQuantity: String(c.minQuantity),
  type: c.coupon.type, value: String(c.coupon.value), maxDiscount: c.coupon.maxDiscount ? String(c.coupon.maxDiscount) : "", minSubtotal: c.coupon.minSubtotal ? String(c.coupon.minSubtotal) : "",
  validDays: String(c.coupon.validDays), note: c.coupon.note, limit: c.limit ? String(c.limit) : "",
});
const toSettings = (d: Draft): unknown => ({
  enabled: d.enabled, minTotal: Number(d.minTotal || 0), productIds: d.productIds, minQuantity: Number(d.minQuantity || 0),
  coupon: { type: d.type, value: Number(d.value || 0), maxDiscount: Number(d.maxDiscount || 0), minSubtotal: Number(d.minSubtotal || 0), validDays: Number(d.validDays || 0), note: d.note.trim() },
  limit: Number(d.limit || 0),
});

/**
 * 購入時のクーポン発券の設定。条件（合計金額・対象の商品と個数）を満たした注文に、番号札に続けてクーポンを印刷する。
 * 上限枚数に達したら発券しない（セルフ注文の商品カードの案内も消える）。保存は責任者だけで、操作ログに残る。
 */
export function CampaignPanel(props: { staffToken: string | null; allowed: boolean; online: boolean }) {
  const saved = useCouponCampaign();
  const signature = JSON.stringify(saved);
  const storedRules = useMemo(() => campaignRules(JSON.parse(signature)), [signature]);
  const [optimistic, setOptimistic] = useState<CampaignRule[] | null>(null);
  const rules = optimistic ?? storedRules;
  useEffect(() => setOptimistic(null), [signature]);
  const [selected, setSelected] = useState(rules[0]?.id ?? "legacy");
  const [created, setCreated] = useState<CampaignRule | null>(null);
  const campaign = created ?? rules.find(rule => rule.id === selected) ?? rules[0] ?? { ...DEFAULT_CAMPAIGN, id: "legacy", name: "条件1" };
  const [deleting, setDeleting] = useState(false), [removing, setRemoving] = useState(false), [removeError, setRemoveError] = useState("");
  const canEdit = props.online && props.allowed && !!props.staffToken;
  const saveRules = (next: CampaignRule[], resetIssuedIds: string[] = []) => post("/api/coupons/campaign", { staffToken: props.staffToken, rules: next.map(rule => ({ id: rule.id, name: rule.name, campaign: campaignSettingsSchema.parse({ enabled: rule.enabled, minTotal: rule.minTotal, productIds: rule.productIds, minQuantity: rule.minQuantity, coupon: rule.coupon, limit: rule.limit }) })), resetIssuedIds });
  const save = async (settings: CampaignSettings, resetIssued: boolean, name: string) => {
    const next = rules.some(rule => rule.id === campaign.id) ? rules.map(rule => rule.id === campaign.id ? { ...settings, id: rule.id, name, issued: rule.issued } : rule) : [...rules, { ...settings, id: campaign.id, name, issued: campaign.issued }];
    await saveRules(next, resetIssued ? [campaign.id] : []);
    setOptimistic(next); setCreated(null); setSelected(campaign.id);
  };
  // 保存済みの条件を消す（その条件では発券しなくなる。発券済みのクーポンは別に保存しているので、そのまま使える）。
  const remove = async () => {
    const next = rules.filter(rule => rule.id !== campaign.id);
    setRemoving(true); setRemoveError("");
    try { await saveRules(next); setOptimistic(next); setSelected(next[0]?.id ?? "legacy"); setDeleting(false); }
    catch (e) { setRemoveError((e as Error).message); }
    finally { setRemoving(false); }
  };
  const isSaved = rules.some(rule => rule.id === campaign.id);
  return <div className={`campaign-editor ${styles.editor}`}><div className="campaign-rule-toolbar">
    <label>編集する発券条件<select value={campaign.id} onChange={event => { setCreated(null); setSelected(event.target.value); }}>{rules.map(rule => <option key={rule.id} value={rule.id}>{rule.name}</option>)}{created && <option value={created.id}>{created.name}（未保存）</option>}</select></label>
    <button type="button" className="secondary" disabled={!props.online || !props.allowed || !props.staffToken || rules.length >= 10 || !!created} onClick={() => setCreated({ ...DEFAULT_CAMPAIGN, id: crypto.randomUUID(), name: `条件${rules.length + 1}` })}>条件を追加</button>
    {created ? <button type="button" className="secondary" onClick={() => setCreated(null)}>追加をやめる</button>
      : isSaved && <button type="button" className="secondary" disabled={!canEdit} onClick={() => { setRemoveError(""); setDeleting(true); }}>この条件を削除</button>}
  </div><p className={`fine-print ${styles.note}`}>条件ごとに別のクーポンを設定できます。複数の条件を満たす注文には、該当する券をそれぞれ1枚ずつ発券します（最大10条件）。</p><CampaignRuleForm key={campaign.id} {...props} campaign={campaign} onSave={save}/>
    <ConfirmDialog open={deleting} title={`「${campaign.name}」を削除しますか？`} confirmLabel="削除する" busy={removing} compact onConfirm={() => void remove()} onCancel={() => setDeleting(false)}>
      <p>この条件ではクーポンを発券しなくなります。すでに発券したクーポンは、そのまま使えます。</p>
      {removeError && <p className="alert" role="alert">{removeError}</p>}
    </ConfirmDialog></div>;
}

function CampaignRuleForm({ staffToken, allowed, online, campaign, onSave }: { staffToken: string | null; allowed: boolean; online: boolean; campaign: CampaignRule; onSave: (settings: CampaignSettings, reset: boolean, name: string) => Promise<void> }) {
  const [name, setName] = useState(campaign.name);
  const products = useLive("products");
  const [draft, setDraft] = useState<Draft>(() => toDraft(campaign));
  const [dirty, setDirty] = useState(false); const [resetIssued, setResetIssued] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const guard = useRef(false);
  // 入力していない間は、ほかの端末で変えた内容（と発券した枚数）に追従する。
  useEffect(() => { if (!dirty) setDraft(toDraft(campaign)); }, [campaign, dirty]);
  const set = (patch: Partial<Draft>) => { setDraft({ ...draft, ...patch }); setDirty(true); setMessage(""); };
  const parsed = campaignSettingsSchema.safeParse(toSettings(draft));
  const problem = parsed.success ? "" : parsed.error.issues[0]?.message ?? "入力を確かめてください。";
  const canEdit = online && !!staffToken && allowed;
  const reason = !staffToken ? "担当者を設定すると変えられます。" : !allowed ? "購入時の発券の設定は責任者だけが変えられます。" : !online ? "オフラインのため保存できません。" : "";
  const remaining = campaignRemaining(campaign);
  async function save() {
    if (guard.current || !parsed.success || !staffToken) return;
    guard.current = true; setBusy(true); setError(""); setMessage("");
    try { await onSave(parsed.data as CampaignSettings, resetIssued, name.trim()); setDirty(false); setResetIssued(false); setMessage("購入時の発券の設定を保存しました。"); }
    catch (e) { setError((e as Error).message); }
    finally { guard.current = false; setBusy(false); }
  }
  const toggleProduct = (id: string) => set({ productIds: draft.productIds.includes(id) ? draft.productIds.filter(p => p !== id) : [...draft.productIds, id] });
  return <form className={`management-panel management-form campaign-panel ${styles.form}`} onSubmit={e => { e.preventDefault(); void save(); }}>
    <h2><Gift size={20}/>購入時のクーポン発券<InfoButton manual="coupons" section="購入時の発券"/></h2>
    <p className="device-note">条件を満たした注文に、番号札に続けてクーポンを1枚印刷します（セルフ注文の完了画面でもお知らせします）。番号札を印刷できないときは発券しません。</p>
    <div className="campaign-status" role="status">
      <b>{campaign.enabled ? (remaining === 0 ? "上限に達したため発券していません" : "発券しています") : "発券していません"}</b>
      <span>{campaign.enabled && `${campaignConditionText(campaign)}で ${couponLabel(campaign.coupon)}`}</span>
      <span>発券した枚数 {campaign.issued}枚{campaign.limit ? `／上限 ${campaign.limit}枚（残り ${remaining}枚）` : "（上限なし）"}</span>
    </div>
    <fieldset disabled={!canEdit || busy} className={`campaign-fields ${styles.fields}`}>
      <div className={`${styles.section} ${styles.wide}`}><label>条件名<input value={name} maxLength={50} required onChange={event => { setName(event.target.value); setDirty(true); }}/></label>
      <div className="segmented" role="radiogroup" aria-label="購入時の発券">{([[true, "発券する"], [false, "発券しない"]] as const).map(([value, label]) => <button type="button" key={label} role="radio" aria-checked={draft.enabled === value} className={draft.enabled === value ? "" : "secondary"} onClick={() => set({ enabled: value })}>{label}</button>)}</div></div>
      <div className={styles.section}><h3>発券する条件（どちらか）</h3>
      <div className={styles.conditions}>
      <label>合計金額（円以上・空欄で使わない）<NumericInput label="発券する合計金額" value={draft.minTotal} onChange={minTotal => set({ minTotal })} maxLength={7} placeholder="使わない"/></label>
      <fieldset className={`campaign-products ${styles.products}`}><legend>対象の商品（合わせて何個以上で発券するか）</legend>
        <label>個数<NumericInput label="対象の商品の個数" value={draft.minQuantity} onChange={minQuantity => set({ minQuantity })} maxLength={2}/></label>
        <div className="campaign-product-list">{products.data.filter(p => !p.isHidden).map(p => <label key={p.id} className="checkbox"><input type="checkbox" checked={draft.productIds.includes(p.id)} onChange={() => toggleProduct(p.id)}/>{p.name}</label>)}</div>
      </fieldset>
      </div></div>
      <div className={styles.section}><h3>渡すクーポン</h3>
      <div className="segmented" role="radiogroup" aria-label="割引の種類">{(["amount", "percent"] as const).map(t => <button type="button" key={t} role="radio" aria-checked={draft.type === t} className={draft.type === t ? "" : "secondary"} onClick={() => set({ type: t })}>{t === "amount" ? "金額（円）" : "率（%）"}</button>)}</div>
      <div className="campaign-row">
        <label>{draft.type === "amount" ? "割引額（円）" : "割引率（%）"}<NumericInput label="発券する割引の値" value={draft.value} onChange={value => set({ value })} maxLength={draft.type === "amount" ? 6 : 3}/></label>
        {draft.type === "percent" && <label>最大割引額（円・任意）<NumericInput label="発券するクーポンの最大割引額" value={draft.maxDiscount} onChange={maxDiscount => set({ maxDiscount })} maxLength={7} placeholder="上限なし"/></label>}
        <label>使える最低購入金額（円・任意）<NumericInput label="発券するクーポンの最低購入金額" value={draft.minSubtotal} onChange={minSubtotal => set({ minSubtotal })} maxLength={7} placeholder="条件なし"/></label>
        <label>有効日数（発券した日から）<NumericInput label="有効日数" value={draft.validDays} onChange={validDays => set({ validDays })} maxLength={3}/></label>
      </div>
      <label>メモ（券に印刷・任意）<input value={draft.note} maxLength={40} onChange={e => set({ note: e.target.value })} placeholder="例：またのお越しをお待ちしています"/></label>
      <label>発券の上限枚数（空欄で上限なし）<NumericInput label="発券の上限枚数" value={draft.limit} onChange={limit => set({ limit })} maxLength={5} placeholder="上限なし"/></label>
      <label className="checkbox"><input type="checkbox" checked={resetIssued} onChange={e => { setResetIssued(e.target.checked); setDirty(true); }}/>発券した枚数を0に戻す（上限を数え直す）</label></div>
    </fieldset>
    {problem && dirty && <p className="button-reason">{problem}</p>}
    {!canEdit && reason && <p className="button-reason">{reason}</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    {message && <Toast tone="success" onClose={() => setMessage("")} autoHide={6000}>{message}</Toast>}
    <button type="submit" disabled={!canEdit || busy || !dirty || !parsed.success || !name.trim()}>{busy ? "保存しています…" : "購入時の発券の設定を保存"}</button>
  </form>;
}
