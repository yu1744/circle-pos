"use client";
import { useEffect, useRef, useState } from "react";
import { DEPARTMENTS, REASONS, VISIT_LABELS, surveySchema, type Reason } from "@/lib/surveys/domain";
import { Dialog } from "./ui";

/** preview は管理画面に出す見本：送信せず、端末に回答済みの印も残さない（その端末のお客様の回答を妨げないため）。 */
export function SurveyForm({ ticket, onDone, preview = false }: { ticket?: string; onDone?: () => void; preview?: boolean }) {
  const [department, setDepartment] = useState(""), [rating, setRating] = useState(0), [visit, setVisit] = useState("");
  const [reasons, setReasons] = useState<Reason[]>([]), [reasonOther, setReasonOther] = useState("");
  const [comment, setComment] = useState(""), [busy, setBusy] = useState(false), [done, setDone] = useState(false), [error, setError] = useState("");
  const requestId = useRef<string | null>(null), guard = useRef(false);
  const storageKey = `krc-survey-completed:${ticket ?? new Date().toISOString().slice(0, 10)}`;
  useEffect(() => { if (preview) return; try { setDone(localStorage.getItem(storageKey) === "yes"); } catch { /* 保存できない場合も回答できる。 */ } }, [storageKey, preview]);
  async function submit() {
    if (guard.current) return;
    requestId.current ??= crypto.randomUUID();
    const parsed = surveySchema.safeParse({ requestId: requestId.current, ...(ticket ? { ticket } : {}), department, rating, reasons, reasonOther: reasons.includes("other") ? reasonOther : "", returnVisit: visit, comment });
    if (!parsed.success) { setError(parsed.error.issues.find(issue => issue.path[0] === "reasonOther")?.message ?? "学科・満足度・また利用したいかを選んでください。"); return; }
    if (preview) { setDone(true); return; }
    guard.current = true; setBusy(true); setError("");
    try {
      const response = await fetch("/api/surveys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data), signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error("送信できませんでした。通信状態を確認して、もう一度お試しください。");
      try { localStorage.setItem(storageKey, "yes"); } catch { /* サーバーでは回答済み。 */ }
      setDone(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "送信できませんでした。"); }
    finally { guard.current = false; setBusy(false); }
  }
  if (done) return <div className="survey-thanks" role="status"><h2>ご協力ありがとうございました</h2><p>いただいたご意見は、今後の改善に活用します。</p>{onDone && <button type="button" onClick={onDone}>待ち状況に戻る</button>}
    {preview && <button type="button" className="secondary" onClick={() => { setDone(false); setDepartment(""); setRating(0); setReasons([]); setReasonOther(""); setVisit(""); setComment(""); }}>見本を最初から</button>}</div>;
  return <form className="survey-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <p>1分ほどのアンケートです。お名前などの個人情報は不要です。</p>
    <fieldset disabled={busy}><legend>あなたの学科を教えてください</legend>{Object.entries(DEPARTMENTS).map(([value, label]) => <label className="survey-choice" key={value}><input type="radio" name={preview ? "preview-department" : "department"} value={value} checked={department === value} onChange={() => setDepartment(value)}/>{label}</label>)}</fieldset>
    <fieldset disabled={busy}><legend>満足度を教えてください</legend><div className="survey-ratings">{[1, 2, 3, 4, 5].map(value => <label key={value}><input type="radio" name={preview ? "preview-rating" : "rating"} value={value} checked={rating === value} onChange={() => setRating(value)}/>{value}</label>)}</div><p className="fine-print">1：不満 ／ 5：満足</p></fieldset>
    <fieldset disabled={busy}><legend>その満足度になった理由を教えてください（いくつでも・任意）</legend>{Object.entries(REASONS).map(([value, label]) => <label className="survey-choice" key={value}><input type="checkbox" checked={reasons.includes(value as Reason)} onChange={event => setReasons(list => event.target.checked ? [...list, value as Reason] : list.filter(item => item !== value))}/>{label}</label>)}
      {reasons.includes("other") && <label>「その他」の内容<input value={reasonOther} maxLength={200} required onChange={event => setReasonOther(event.target.value)}/></label>}</fieldset>
    <fieldset disabled={busy}><legend>また利用したいですか？</legend>{Object.entries(VISIT_LABELS).map(([value, label]) => <label className="survey-choice" key={value}><input type="radio" name={preview ? "preview-visit" : "visit"} value={value} checked={visit === value} onChange={() => setVisit(value)}/>{label}</label>)}</fieldset>
    <label>ご意見・ご感想（任意）<textarea rows={4} maxLength={1000} value={comment} disabled={busy} onChange={event => setComment(event.target.value)}/></label>
    {error && <p className="alert" role="alert">{error}</p>}
    <button type="submit" disabled={busy || !department || !rating || !visit || (reasons.includes("other") && !reasonOther.trim())}>{busy ? "送信しています…" : "回答を送信"}</button>
    {preview && <p className="fine-print">見本です。押しても送信しません。</p>}
  </form>;
}

export function SurveyInvitation({ ticket }: { ticket: string }) {
  const [open, setOpen] = useState(false), [answering, setAnswering] = useState(false);
  useEffect(() => {
    try { if (localStorage.getItem(`krc-survey-completed:${ticket}`) === "yes" || sessionStorage.getItem(`krc-survey-prompted:${ticket}`)) return; } catch { /* 案内自体は表示できる。 */ }
    const timer = setTimeout(() => setOpen(true), 1000);
    return () => clearTimeout(timer);
  }, [ticket]);
  const close = () => { setOpen(false); setAnswering(false); try { sessionStorage.setItem(`krc-survey-prompted:${ticket}`, "yes"); } catch { /* 次に開いたときだけ再表示される。 */ } };
  return <><button type="button" className="secondary" onClick={() => { setAnswering(true); setOpen(true); }}>アンケートに協力する</button><Dialog open={open} title={answering ? "ご利用アンケート" : "アンケートにご協力ください"} onClose={close}>
    {answering ? <SurveyForm ticket={ticket} onDone={close}/> : <div className="survey-invitation"><p>サービス改善のため、1分ほどのアンケートにご協力ください。回答は任意です。</p><button type="button" onClick={() => setAnswering(true)}>アンケートに回答する</button><button type="button" className="secondary" onClick={close}>今は回答しない</button></div>}
  </Dialog></>;
}
