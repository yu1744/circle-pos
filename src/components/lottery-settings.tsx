"use client";
import { useEffect, useState } from "react";
import { useLive } from "@/hooks/use-live";
import { EMPTY_LOTTERY, lotterySettingsSchema, type LotterySettings } from "@/lib/lottery/domain";
import { post } from "./session";
import { Toast } from "./toast";
import styles from "./recommendations.module.css";
export function LotterySettingsPanel({ token, allowed, online }: { token: string | null; allowed: boolean; online: boolean }) {
  const products = useLive("products");
  const [settings, setSettings] = useState<LotterySettings>(EMPTY_LOTTERY), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [loadError, setLoadError] = useState(false);
  const [error, setError] = useState(""), [message, setMessage] = useState("");
  useEffect(() => { let active = true; void post<{ settings: LotterySettings | null }>("/api/coupons/lottery", { action: "list" }).then(result => {
    if (active) { const raw = result.settings; setSettings(raw ? lotterySettingsSchema.parse({ enabled: raw.enabled, validDays: raw.validDays, prizes: raw.prizes }) : EMPTY_LOTTERY); }
  }).catch(cause => { if (active) { setError(cause.message); setLoadError(true); } }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, []);
  const setPrize = (index: number, patch: Partial<LotterySettings["prizes"][number]>) => setSettings(value => ({ ...value, prizes: value.prizes.map((prize, i) => i === index ? { ...prize, ...patch } : prize) }));
  const probability = settings.prizes.reduce((sum, prize) => sum + Math.round(prize.probability * 100), 0) / 100;
  async function save() {
    setError(""); setMessage("");
    const parsed = lotterySettingsSchema.safeParse(settings);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setBusy(true); setError(""); setMessage("");
    try { await post("/api/coupons/lottery", { ...parsed.data, staffToken: token }); setMessage("注文時の抽選設定を保存しました。"); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <section className={`management-panel ${styles.settings}`}><h2>注文時の抽選</h2><p>注文ごとに1回抽選し、当選すると番号札とは別に券を印刷します。プリンタを使えない場合は発券しません。</p><p>抽選券はこの会計から使用できます。無料商品券はQRで指定商品を1点追加でき、券だけの0円会計にも使えます。</p>
    {error && <Toast tone="error" onClose={() => setError("")}>{error}</Toast>}{message && <Toast tone="success" onClose={() => setMessage("")}>{message}</Toast>}
    <fieldset disabled={loading || busy || loadError || !allowed || !online} className={`${styles.rules} ${styles.lotteryRules}`}>
      <label className="checkbox"><input type="checkbox" checked={settings.enabled} onChange={e => setSettings({ ...settings, enabled: e.target.checked })}/>注文時に抽選する</label>
      <label className={styles.validDays}>券の有効日数（当日を含む）<input type="number" min={1} max={365} value={settings.validDays} onChange={e => setSettings({ ...settings, validDays: Number(e.target.value) })}/></label>
      {settings.prizes.map((prize, i) => <fieldset key={prize.id} className={`management-panel ${styles.prize}`}><legend>景品{i + 1}</legend>
        <label>景品名<input value={prize.name} maxLength={40} onChange={e => setPrize(i, { name: e.target.value })}/></label>
        <label>当選確率（%）<input type="number" min={0.01} max={100} step={0.01} value={prize.probability} onChange={e => setPrize(i, { probability: Number(e.target.value) })}/></label>
        <label>景品の種類<select value={prize.type} onChange={e => setPrize(i, { type: e.target.value as typeof prize.type, value: e.target.value === "product" ? 0 : 100 })}><option value="product">指定商品1点無料</option><option value="amount">金額割引</option><option value="percent">割合割引</option></select></label>
        {prize.type === "product" ? <label>無料で追加する商品<select value={prize.productId ?? ""} onChange={e => setPrize(i, { productId: e.target.value })}><option value="">商品を選んでください</option>{products.data.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label> : <label>{prize.type === "amount" ? "割引額（円）" : "割引率（%）"}<input type="number" min={1} max={prize.type === "amount" ? 100000 : 100} value={prize.value} onChange={e => setPrize(i, { value: Number(e.target.value) })}/></label>}
        <button type="button" className="secondary" onClick={() => setSettings({ ...settings, prizes: settings.prizes.filter((_, index) => index !== i) })}>景品{i + 1}を削除</button>
      </fieldset>)}
      <button type="button" className="secondary" disabled={settings.prizes.length >= 20} onClick={() => setSettings({ ...settings, prizes: [...settings.prizes, { id: crypto.randomUUID(), name: "", type: "product", productId: undefined, value: 0, probability: 5 }] })}>景品を追加</button>
      <p role="status">当選確率の合計：{probability}% ／ 外れ：{Math.max(0, Math.round((100 - probability) * 100) / 100)}%</p>
      <button type="button" onClick={save}>抽選設定を保存</button>
    </fieldset><p className="fine-print">確率は各注文で独立して判定します。当選枚数を保証するものではありません。無料商品の在庫は引換時に確認します。購入時発券も有効な場合は、その券も追加で印刷します。</p></section>;
}
