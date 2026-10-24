"use client";
import { useState } from "react";
import type { Product } from "@/types/order";
import { useRecommendations } from "@/hooks/use-recommendations";
import { categoryOf, recommendationRulesSchema, type RecommendationRule } from "@/lib/recommendations/domain";
import { post } from "./session";
import { Toast } from "./toast";
import styles from "./recommendations.module.css";
export function RecommendationSettings({ products, token, allowed, online }: { products: Product[]; token?: string; allowed: boolean; online: boolean }) {
  const saved = useRecommendations();
  const [draft, setDraft] = useState<RecommendationRule[] | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const rules = draft ?? saved.rules;
  const categories = [...new Set([...products.map(categoryOf), ...rules.flatMap(rule => [rule.from, rule.to]).filter(Boolean)])].sort();
  const disabled = !allowed || !online || saved.loading || !!saved.error || busy;
  async function save() {
    const parsed = recommendationRulesSchema.safeParse(rules);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setBusy(true); setError(""); setMessage("");
    try { await post("/api/products/recommendations", { rules: parsed.data, staffToken: token }); setMessage("おすすめ設定を保存しました。"); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <section className={`management-panel ${styles.settings}`}>
    <h2>カテゴリからおすすめする商品</h2><p>注文確認画面で、対象カテゴリの商品が注文に含まれていれば、おすすめ商品を最大3品ご案内します。他カテゴリとの組み合わせでも表示し、売り切れ・非表示・追加済みの商品は除きます。</p>
    {!allowed && <p role="status">メニューを編集できる担当者に切り替えてください。</p>}
    {saved.loading && <p role="status">設定を読み込んでいます…</p>}
    {(saved.error || error) && <p className="alert" role="alert">{saved.error || error}</p>}
    {message && <Toast tone="success" onClose={() => setMessage("")}>{message}</Toast>}
    {!rules.length && <p className="fine-print">まだ設定がありません。例：スイーツを選んだら、ドリンクをおすすめする。</p>}
    <fieldset disabled={disabled} className={styles.rules}>
      {rules.map((rule, index) => <div className={styles.rule} key={index}>
        <label>選んだカテゴリ（条件{index + 1}）<select value={rule.from} onChange={event => setDraft(rules.map((value, i) => i === index ? { ...value, from: event.target.value } : value))}><option value="">選んでください</option>{categories.map(value => <option key={value}>{value}</option>)}</select></label>
        <span className={styles.arrow}>→</span><label>おすすめするカテゴリ（条件{index + 1}）<select value={rule.to} onChange={event => setDraft(rules.map((value, i) => i === index ? { ...value, to: event.target.value } : value))}><option value="">選んでください</option>{categories.map(value => <option key={value}>{value}</option>)}</select></label>
        <button type="button" className="secondary" onClick={() => setDraft(rules.filter((_, i) => i !== index))} aria-label={`条件${index + 1}を削除`}>削除</button>
      </div>)}
      <button type="button" className="secondary" disabled={rules.length >= 20 || categories.length < 2} onClick={() => setDraft([...rules, { from: "", to: "" }])}>条件を追加</button>
    </fieldset>
    <p className="fine-print">最大20条件。すべて削除して保存すると、おすすめを表示しません。商品はメニューの表示順で選びます。</p>
    <button type="button" disabled={disabled} onClick={save}>{busy ? "保存しています…" : "おすすめ設定を保存"}</button>
  </section>;
}
