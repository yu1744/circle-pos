"use client";
import { useCallback, useEffect, useState } from "react";
import { useCurrentStaff } from "@/hooks/use-staff";
import { DEPARTMENTS, REASONS, VISIT_LABELS, type SurveyResponse } from "@/lib/surveys/domain";
import { post } from "./session";
import { CashierNav } from "./section-nav";
import { Toast } from "./toast";
import { SurveyForm } from "./survey";

export function SurveyManager() {
  const { staff, isManager } = useCurrentStaff();
  const [responses, setResponses] = useState<SurveyResponse[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!staff || !isManager) return;
    setBusy(true); setError("");
    try { const result = await post<{ responses: SurveyResponse[] }>("/api/surveys", { action: "list", staffToken: staff.token }); setResponses(result.responses ?? []); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }, [staff?.token, isManager]);
  useEffect(() => { void load(); }, [load]);
  return <><CashierNav/><div className="survey-layout">{!isManager ? <p className="empty">アンケートの回答は責任者だけが確認できます。</p> : <section className="management-panel survey-manager">
    <div className="section-title"><h2>アンケートの回答</h2><button type="button" className="secondary" disabled={busy} onClick={() => void load()}>{busy ? "読み込んでいます…" : "回答を更新"}</button></div>
    <p>最新100件を表示します。回答{responses.length}件{responses.length ? `・平均満足度 ${(responses.reduce((sum, response) => sum + response.rating, 0) / responses.length).toFixed(1)} / 5` : ""}</p>
    {error && <Toast tone="error" onClose={() => setError("")}>{error}</Toast>}
    {!responses.length && !busy && <p className="empty">まだ回答はありません。</p>}
    <div className="survey-response-list">{responses.map(response => <article key={response.id}>
      <h3>{response.department ? `${DEPARTMENTS[response.department]}・` : ""}{response.rating} / 5 ・{VISIT_LABELS[response.returnVisit]}</h3><p className="fine-print">{new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", dateStyle: "short", timeStyle: "short" }).format(response.createdAt)}{response.callNumber ? ` ・${response.callNumber}` : ""}</p>
      {!!response.reasons?.length && <p>理由：{response.reasons.map(reason => reason === "other" ? `その他（${response.reasonOther ?? ""}）` : REASONS[reason]).join("、")}</p>}
      {response.comment && <p className="survey-comment">{response.comment}</p>}
    </article>)}</div>
  </section>}
    {/* 回答の読み方が分かるよう、お客様が見る回答のページを右に出す（送信しない見本）。 */}
    <section className="management-panel survey-preview-panel" aria-label="回答ページの見本">
      <h2>回答ページの見本</h2>
      <p className="fine-print">お客様には、番号札の QR から開く待ち状況のページで案内します（/survey でも開けます）。</p>
      <div className="survey-preview"><h3>ご利用アンケート</h3><SurveyForm preview/></div>
    </section>
  </div></>;
}
