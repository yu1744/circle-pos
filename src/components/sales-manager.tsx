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
import { Printer } from "lucide-react";
import { printElement } from "@/lib/print";
import { useDeviceSettings, usePrinterStatus } from "@/hooks/use-printer";
import { Toast } from "./toast";
import { InfoButton } from "./manual-dialog";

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
  async function run(from: string, to: string) {
    if (guard.current) return;
    if (!salesRangeSchema.safeParse({ from, to }).success) { setError("有効な開始日・終了日を日付順に指定してください。"); setReport(null); return; }
    guard.current = true; setBusy(true); setError(""); setReport(null);
    try { setReport(await post<SalesReport>("/api/sales", { from, to })); }
    catch (e) { setError((e as Error).message); }
    finally { guard.current = false; setBusy(false); }
  }
  // よく見る期間は1回で集計する（日付を選び直す手間を省く）。
  const daysAgo = (days: number) => businessDate(new Date(Date.now() - days * 86_400_000));
  const presets = [{ label: "今日", from: daysAgo(0), to: daysAgo(0) }, { label: "昨日", from: daysAgo(1), to: daysAgo(1) }, { label: "直近7日", from: daysAgo(6), to: daysAgo(0) }];
  return <>
    <CashierNav/>
    <p className="notice">会計した日で集計（税込）。会計取消（現金返金）は取り消した日に差し引きます。Square側で行った返金は反映されません。</p>
    <form className="management-panel sales-filter" onSubmit={e => { e.preventDefault(); void run(from, to); }}>
      <label>開始日<input type="date" required value={from} disabled={busy} onChange={e => setFrom(e.target.value)}/></label>
      <label>終了日<input type="date" required value={to} min={from} disabled={busy} onChange={e => setTo(e.target.value)}/></label>
      <button disabled={busy || !online}>{busy ? "集計しています…" : "売上を集計・更新"}</button>
      <div className="sales-presets" role="group" aria-label="期間をすぐ集計">{presets.map(p => <button type="button" key={p.label} className="secondary" aria-pressed={from === p.from && to === p.to} disabled={busy || !online} onClick={() => { setFrom(p.from); setTo(p.to); void run(p.from, p.to); }}>{p.label}</button>)}</div>
    </form>
    {error && <Toast key={error} tone="error" onClose={() => setError("")}>{error}</Toast>}
    {current ? <div className="sales-report">
      <div className="section-title"><p>{current.from} 〜 {current.to} ／ 更新 {new Date(current.generatedAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}（日本時間）</p><div className="report-actions"><SalesPrint report={current}/><button className="secondary" onClick={() => downloadCsv(salesCsv(current), `sales-${current.from}-${current.to}.csv`)}>CSV出力</button></div></div>
      <div className="sales-stats">{[["売上（税込）", yen(current.amount)], ["会計件数", `${current.count}件`], ["現金", yen(current.cash)], ["Square", yen(current.square)], ["割引", yen(current.discount)], ...(current.refundCount ? [["会計取消（返金）", `${current.refundCount}件 ${yen(-current.refunds)}`]] : [])].map(([label, value]) => <div className="management-panel" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      {!current.count && <p className="empty">この期間に会計完了した注文はありません。</p>}
      <HourlySales key={`${current.from}-${current.to}-${current.generatedAt}`} report={current}/>
      <section className="management-panel"><h2>日別売上<InfoButton manual="sales" section="集計"/></h2><div className="table-scroll"><table className="management-table"><thead><tr><th>会計日</th><th>件数</th><th>売上</th><th>現金</th><th>Square</th></tr></thead><tbody>{current.daily.map(d => <tr key={d.date}><th>{d.date}</th><td>{d.count}</td><td>{yen(d.amount)}</td><td>{yen(d.cash)}</td><td>{yen(d.square)}</td></tr>)}</tbody></table></div></section>
      <section className="management-panel"><h2>税率別</h2><div className="table-scroll"><table className="management-table"><thead><tr><th>税率</th><th>対象額（税込・割引後）</th><th>うち消費税</th></tr></thead><tbody>{current.taxes.map(t => <tr key={t.rate}><th>{t.rate}%{t.rate === 8 ? "（軽減税率）" : ""}</th><td>{yen(t.amount)}</td><td>{yen(t.tax)}</td></tr>)}</tbody></table></div></section>
      <section className="management-panel"><h2>商品別売上</h2><div className="table-scroll"><table className="management-table"><thead><tr><th>商品名</th><th>販売数</th><th>売上（割引前）</th></tr></thead><tbody>{current.products.map(p => <tr key={p.id}><th>{p.name}</th><td>{p.quantity}</td><td>{yen(p.amount)}</td></tr>)}</tbody></table></div></section>
      <section className="management-panel"><h2>担当者別売上</h2><div className="table-scroll"><table className="management-table"><thead><tr><th>担当者</th><th>件数</th><th>売上</th><th>現金</th><th>Square</th></tr></thead><tbody>{current.staff.map(s => <tr key={s.id || "none"}><th>{s.name}</th><td>{s.count}</td><td>{yen(s.amount)}</td><td>{yen(s.cash)}</td><td>{yen(s.square)}</td></tr>)}</tbody></table></div></section>
      <section className="management-panel"><h2>キャンセル・会計取消（{current.cancellations.length}件）</h2>{current.cancellations.length ? <div className="table-scroll"><table className="management-table"><thead><tr><th>呼出番号</th><th>日時</th><th>種類</th><th>金額</th><th>理由</th><th>担当者</th></tr></thead><tbody>{current.cancellations.map(c => <tr key={c.id}><th>{c.callNumber}</th><td>{new Date(c.at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</td><td>{c.kind === "refund" ? "会計取消" : "キャンセル"}</td><td>{yen(c.amount)}</td><td className="cell-text">{c.reason}</td><td>{c.staffName}</td></tr>)}</tbody></table></div> : <p className="empty">この期間のキャンセル・会計取消はありません。</p>}</section>
    </div> : !busy && !error && <p className="empty">期間を選んで「売上を集計・更新」を押してください。</p>}
  </>;
}

/**
 * 売上の印刷。レシートプリンタを使えるときは売上レポートをレシートプリンタに送り、
 * 使えないときはこの画面の集計を端末の印刷（AirPrint など）で出す。
 */
function SalesPrint({ report }: { report: SalesReport }) {
  const devices = useDeviceSettings(); const printers = usePrinterStatus();
  const printer = devices.printer && printers.length > 0;
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(""); const [error, setError] = useState("");
  async function print() {
    if (!printer) { const area = document.querySelector(".sales-report") as HTMLElement | null; if (area) printElement(area); return; }
    setBusy(true); setMessage(""); setError("");
    try { await post("/api/printer/print", { kind: "sales", from: report.from, to: report.to }); setMessage("売上レポートをレシートプリンタに送りました。"); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" className="secondary" disabled={busy} onClick={print}><Printer size={18}/>{busy ? "送信中…" : printer ? "レシートプリンタで印刷" : "印刷"}</button>
    {message && <Toast key={message} tone="success" onClose={() => setMessage("")} autoHide={6000}>{message}</Toast>}
    {error && <span className="alert" role="alert">{error}</span>}
  </>;
}
