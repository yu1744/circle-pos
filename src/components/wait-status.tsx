"use client";
import { LoadingIndicator } from "./loading-indicator";
import { useEffect, useState } from "react";
import { BellRing, CheckCircle2, Clock3, XCircle } from "lucide-react";
import type { WaitStatus } from "@/lib/wait/domain";
import { SurveyInvitation } from "./survey";

const REFRESH_MS = 15_000;
/**
 * お客様が番号札の QR から開く待ち状況。ログインなしで見るので、数秒おきにサーバーへ問い合わせて更新する。
 * 呼ばれたら（調理完了）受付へ来てもらうよう、いちばん目立つ形で出す。
 */
export function WaitStatusView({ ticket }: { ticket: string }) {
  const [state, setState] = useState<WaitStatus | null>(null);
  const [error, setError] = useState(false);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  useEffect(() => {
    let stopped = false;
    const load = async () => {
      try {
        const response = await fetch(`/api/wait/${encodeURIComponent(ticket)}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
        if (!response.ok) throw new Error();
        const result = await response.json() as WaitStatus;
        if (!stopped) { setState(result); setError(false); setCheckedAt(Date.now()); }
      } catch { if (!stopped) setError(true); }
    };
    void load();
    const timer = setInterval(load, REFRESH_MS);
    // 画面を開き直したとき（スマートフォンを再び見たとき）は、すぐに最新にする。
    const visible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", visible);
    return () => { stopped = true; clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  }, [ticket]);
  const time = checkedAt ? new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(checkedAt) : "";
  return <section className="wait-status" aria-live="polite">
    {!state ? error ? <p className="empty" role="status">待ち状況を確認できません。通信状態を確認してください。</p> : <LoadingIndicator description="待ち状況を確認しています…"/>
      : state.status === "not-found" ? <div className="wait-card"><XCircle size={48}/><h2>注文が見つかりません</h2><p>番号札の QR をもう一度読み取ってください。わからないときは受付にお声がけください。</p></div>
      : <>
        <p className="eyebrow">あなたの呼出番号</p>
        <strong className="wait-number fuda fuda-bold">{state.callNumber}</strong>
        {state.status === "queued" && <div className="wait-card"><Clock3 size={40}/><h2>調理中です</h2>
          <p>{state.ahead === 0 ? "次にお作りします。" : <>あなたの前に <b>{state.ahead}件</b> の注文があります。</>}</p>
          {state.waitMinutes !== null && <p className="wait-estimate">調理完了まで 約{state.waitMinutes}分（目安）</p>}
          <p>番号が呼ばれたら受付へお越しください。</p></div>}
        {state.status === "ready" && <div className="wait-card ready"><BellRing size={48}/><h2>調理が完了しました</h2><p><b>受付へお越しください。</b><br/>お会計は商品のお受け取り時です。</p></div>}
        {state.status === "completed" && <div className="wait-card done"><CheckCircle2 size={48}/><h2>お受け取り済みです</h2><p>ご利用ありがとうございました。</p></div>}
        {state.status === "cancelled" && <div className="wait-card"><XCircle size={48}/><h2>この注文は取り消されました</h2><p>わからないときは受付にお声がけください。</p></div>}
        {(state.status === "queued" || state.status === "ready") && <p className="fine-print">{error ? "通信できません。表示が最新でない可能性があります。" : `${time} 時点・自動で更新します`}</p>}
        {state.status !== "cancelled" && <SurveyInvitation ticket={ticket}/>}
      </>}
  </section>;
}
