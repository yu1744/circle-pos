"use client";
import { useEffect, useRef, useState } from "react";
import { businessDate } from "@/lib/orders/domain";
import { salesCsv, salesRangeSchema, type SalesReport } from "@/lib/sales/domain";
import { downloadCsv } from "@/lib/csv";
import { useOnline } from "@/hooks/use-live";
import { post } from "./session";
import { yen } from "./ui";
import { CashierNav } from "./section-nav";
import { HourlySales } from "./hourly-sales";

export function SalesManager() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [report, setReport] = useState<SalesReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const guard = useRef(false);
  const online = useOnline();
  useEffect(() => { const today = businessDate(new Date()); setFrom(today); setTo(today); }, []);
  const current = report && report.from === from && report.to === to ? report : null;
  return <>
    <CashierNav/>
    <p className="notice">日本時間の会計完了日で税込売上を集計します。未会計・決済確認待ち・取り消した会計（現金返金）は含みません。Square側で行った返金は反映されません。</p>
    <form className="management-panel sales-filter" onSubmit={async e => {
      e.preventDefault(); if (guard.current) return;
      if (!salesRangeSchema.safeParse({ from, to }).success) { setError("有効な開始日・終了日を日付順に指定してください。"); setReport(null); return; }
      guard.current = true; setBusy(true); setError(""); setReport(null);
      try { setReport(await post<SalesReport>("/api/sales", { from, to })); }
      catch (e) { setError((e as Error).message); }
      finally { guard.current = false; setBusy(false); }
    }}>
      <label>開始日<input type="date" required value={from} disabled={busy} onChange={e => setFrom(e.target.value)}/></label>
      <label>終了日<input type="date" required value={to} min={from} disabled={busy} onChange={e => setTo(e.target.value)}/></label>
      <button disabled={busy || !online}>{busy ? "集計しています…" : "売上を集計・更新"}</button>
    </form>
    {error && <p className="alert" role="alert">{error}</p>}
    {current ? <>
      <div className="section-title"><p>{current.from} 〜 {current.to} ／ 更新 {new Date(current.generatedAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}（日本時間）</p><button className="secondary" onClick={() => downloadCsv(salesCsv(current), `sales-${current.from}-${current.to}.csv`)}>CSV出力</button></div>
      <div className="sales-stats">{[["売上（税込）", yen(current.amount)], ["会計件数", `${current.count}件`], ["現金", yen(current.cash)], ["Square", yen(current.square)], ["割引", yen(current.discount)]].map(([label, value]) => <div className="management-panel" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      {!current.count && <p className="empty">この期間に会計完了した注文はありません。</p>}
      <HourlySales key={`${current.from}-${current.to}-${current.generatedAt}`} report={current}/>
      <section className="management-panel"><h2>日別売上</h2><div className="table-scroll"><table className="management-table"><thead><tr><th>会計日</th><th>件数</th><th>売上</th><th>現金</th><th>Square</th></tr></thead><tbody>{current.daily.map(d => <tr key={d.date}><th>{d.date}</th><td>{d.count}</td><td>{yen(d.amount)}</td><td>{yen(d.cash)}</td><td>{yen(d.square)}</td></tr>)}</tbody></table></div></section>
      <section className="management-panel"><h2>税率別</h2><p>税込・割引後の金額と、その中の消費税額です。割引は税率ごとの金額に比例して配分し、税額は注文ごとに1円未満を切り捨てています。</p><div className="table-scroll"><table className="management-table"><thead><tr><th>税率</th><th>対象額</th><th>消費税額</th></tr></thead><tbody>{current.taxes.map(t => <tr key={t.rate}><th>{t.rate}%{t.rate === 8 ? "（軽減税率）" : ""}</th><td>{yen(t.amount)}</td><td>{yen(t.tax)}</td></tr>)}</tbody></table></div></section>
      <section className="management-panel"><h2>商品別売上</h2><p>同一商品IDで合算。商品名は期間内の最新会計時、金額は各注文時の価格（割引前）です。</p><div className="table-scroll"><table className="management-table"><thead><tr><th>商品名</th><th>販売数</th><th>売上</th></tr></thead><tbody>{current.products.map(p => <tr key={p.id}><th>{p.name}</th><td>{p.quantity}</td><td>{yen(p.amount)}</td></tr>)}</tbody></table></div></section>
      <section className="management-panel"><h2>担当者別売上</h2><p>会計した担当者で集計します（Square決済は決済を始めた担当者）。担当者機能より前の会計は「担当者なし」にまとめます。</p><div className="table-scroll"><table className="management-table"><thead><tr><th>担当者</th><th>件数</th><th>売上</th><th>現金</th><th>Square</th></tr></thead><tbody>{current.staff.map(s => <tr key={s.id || "none"}><th>{s.name}</th><td>{s.count}</td><td>{yen(s.amount)}</td><td>{yen(s.cash)}</td><td>{yen(s.square)}</td></tr>)}</tbody></table></div></section>
      <section className="management-panel"><h2>キャンセル・会計取消（{current.cancellations.length}件）</h2><p>キャンセルまたは会計取消をした日時で抽出します。会計取消はドロアから現金を返金したものです。</p>{current.cancellations.length ? <div className="table-scroll"><table className="management-table"><thead><tr><th>呼出番号</th><th>日時</th><th>種類</th><th>金額</th><th>理由</th><th>担当者</th></tr></thead><tbody>{current.cancellations.map(c => <tr key={c.id}><th>{c.callNumber}</th><td>{new Date(c.at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</td><td>{c.kind === "refund" ? "会計取消" : "キャンセル"}</td><td>{yen(c.amount)}</td><td className="cell-text">{c.reason}</td><td>{c.staffName}</td></tr>)}</tbody></table></div> : <p className="empty">この期間のキャンセル・会計取消はありません。</p>}</section>
    </> : !busy && !error && <p className="empty">期間を選んで「売上を集計・更新」を押してください。</p>}
  </>;
}
