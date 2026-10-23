"use client";
import { useCallback, useEffect, useState } from "react";
import { useCurrentStaff } from "@/hooks/use-staff";
import { DEPARTMENTS, RATING_GROUPS, REASONS, VISIT_LABELS, type RatingGroup, type SurveyResponse, type SurveySummary } from "@/lib/surveys/domain";
import { post } from "./session";
import { CashierNav } from "./section-nav";
import { Toast } from "./toast";
import { SurveyForm } from "./survey";

const GROUPS = Object.keys(RATING_GROUPS) as RatingGroup[];
const averageText = (value: number | null) => value === null ? "—" : `${value.toFixed(1)} / 5`;

/** 1色の横棒。件数は棒の右に数字で出す（色だけで読ませない）。 */
function Bar({ label, value, max }: { label: string; value: number; max: number }) {
  return <div className="survey-bar" title={`${label}：${value}件`}>
    <span className="survey-bar-label">{label}</span>
    <span className="survey-bar-track"><span className="survey-bar-fill" style={{ width: max ? `${value / max * 100}%` : 0 }}/></span>
    <span className="survey-bar-value">{value}件</span>
  </div>;
}

/** 全件の集計：回答数・平均満足度・満足度の分布・学科別・理由（満足／ふつう／不満に分けて）。 */
function SurveySummaryPanel({ summary }: { summary: SurveySummary }) {
  const maxRating = Math.max(...summary.ratings);
  return <section className="management-panel survey-summary" aria-label="アンケートの集計">
    <h2>集計（すべての回答）</h2>
    <div className="sales-stats">{[["回答数", `${summary.count}件`], ["平均満足度", averageText(summary.average)]].map(([label, value]) => <div className="management-panel" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    <h3>満足度の分布</h3>
    <div className="survey-bars">{[5, 4, 3, 2, 1].map(value => <Bar key={value} label={`${value}${value === 5 ? "（満足）" : value === 1 ? "（不満）" : ""}`} value={summary.ratings[value - 1]} max={maxRating}/>)}</div>
    <h3>学科別</h3>
    <div className="table-scroll"><table className="management-table"><thead><tr><th>学科</th><th>回答数</th><th>平均満足度</th></tr></thead>
      <tbody>{summary.departments.map(row => <tr key={row.key}><th scope="row">{row.key === "unknown" ? "学科なし（以前の回答）" : DEPARTMENTS[row.key]}</th><td>{row.count}件</td><td>{averageText(row.average)}</td></tr>)}</tbody></table></div>
    <h3>満足度の理由</h3>
    <p className="fine-print">理由はいくつでも選べるので、合計は回答数と一致しません。</p>
    <div className="table-scroll"><table className="management-table"><thead><tr><th>理由</th>{GROUPS.map(group => <th key={group}>{RATING_GROUPS[group]}</th>)}<th>計</th></tr></thead>
      <tbody>{summary.reasons.map(row => <tr key={row.key}><th scope="row">{REASONS[row.key]}</th>{GROUPS.map(group => <td key={group}>{row.byGroup[group]}件</td>)}<td>{row.total}件</td></tr>)}</tbody></table></div>
  </section>;
}

export function SurveyManager() {
  const { staff, isManager } = useCurrentStaff();
  const [responses, setResponses] = useState<SurveyResponse[]>([]), [summary, setSummary] = useState<SurveySummary | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!staff || !isManager) return;
    setBusy(true); setError("");
    try { const result = await post<{ responses: SurveyResponse[]; summary?: SurveySummary }>("/api/surveys", { action: "list", staffToken: staff.token }); setResponses(result.responses ?? []); setSummary(result.summary ?? null); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }, [staff?.token, isManager]);
  useEffect(() => { void load(); }, [load]);
  return <><CashierNav/><div className="survey-layout">{!isManager ? <p className="empty">アンケートの回答は責任者だけが確認できます。</p> : <div className="survey-main">
    {summary && summary.count > 0 && <SurveySummaryPanel summary={summary}/>}
    <section className="management-panel survey-manager">
      <div className="section-title"><h2>アンケートの回答</h2><button type="button" className="secondary" disabled={busy} onClick={() => void load()}>{busy ? "読み込んでいます…" : "回答を更新"}</button></div>
      <p>最新100件を表示します。</p>
      {error && <Toast tone="error" onClose={() => setError("")}>{error}</Toast>}
      {!responses.length && !busy && <p className="empty">まだ回答はありません。</p>}
      <div className="survey-response-list">{responses.map(response => <article key={response.id}>
        <h3>{response.department ? `${DEPARTMENTS[response.department]}・` : ""}{response.rating} / 5{response.returnVisit ? ` ・${VISIT_LABELS[response.returnVisit]}` : ""}</h3><p className="fine-print">{new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", dateStyle: "short", timeStyle: "short" }).format(response.createdAt)}{response.callNumber ? ` ・${response.callNumber}` : ""}</p>
        {!!response.reasons?.length && <p>理由：{response.reasons.map(reason => reason === "other" ? `その他（${response.reasonOther ?? ""}）` : REASONS[reason]).join("、")}</p>}
        {response.comment && <p className="survey-comment">{response.comment}</p>}
      </article>)}</div>
    </section>
  </div>}
    {/* 回答の読み方が分かるよう、お客様が見る回答のページを右に出す（送信しない見本）。 */}
    <section className="management-panel survey-preview-panel" aria-label="回答ページの見本">
      <h2>回答ページの見本</h2>
      <p className="fine-print">お客様には、番号札の QR から開く待ち状況のページで案内します（/survey でも開けます）。</p>
      <div className="survey-preview"><h3>ご利用アンケート</h3><SurveyForm preview/></div>
    </section>
  </div></>;
}
