"use client";
import { useRef, useState } from "react";
import { AlertTriangle, UserRound } from "lucide-react";
import { staffCodeSchema, staffPinSchema } from "@/lib/staff/domain";
import { useOnline } from "@/hooks/use-live";
import { post } from "./session";
import { ConfirmDialog } from "./ui";
import { Keypad, NumericInput } from "./keypad";
import { NumberNotice } from "./kiosk-number";
import { KioskPrinterStatus } from "./kiosk-printer-status";

type StaffToken = { token: string; staffName: string };
const CANCEL_REASON = "番号札を印刷できなかったため（セルフ注文の端末で取消）";

/**
 * 番号札を印刷できなかったときの案内とスタッフ用の操作。お客様にはスタッフを呼んでもらい、
 * 来たスタッフがIDとパスを入れて、再印刷・注文のキャンセル・番号を伝えて戻る、のどれかを選ぶ。
 * 番号を伝えて戻るときは、お客様が控えられるよう、呼出番号を画面いっぱいに出してから注文画面に戻る。
 * お客様用の端末なので、担当者はこの操作の間だけ切り替え、終わったら外す（端末に残さない）。
 */
/** スタッフに見せる、印刷できなかった原因。 */
const PROBLEM: Record<string, string> = {
  "not-configured": "サーバーにプリンタの設定（EPSON_SDP_SECRET）がありません。管理者に設定を依頼するか、機器設定でプリンタをオフにしてください。",
  offline: "プリンタからの問い合わせがありません。電源・ネットワーク・Server Direct Print の設定を確認してください。",
};
export function TicketTrouble({ order, problem, onReprinted, onFinished }: { order: { id: string; callNumber: string }; problem?: string | null; onReprinted: (printJobId: string | null) => void; onFinished: () => void }) {
  const online = useOnline();
  // number は「番号を伝えて注文画面に戻る」を選んだあと、お客様に呼出番号を見せている間。
  const [step, setStep] = useState<"idle" | "sign-in" | "actions" | "cancel" | "number">("idle");
  const [code, setCode] = useState(""); const [pin, setPin] = useState("");
  const [staff, setStaff] = useState<StaffToken | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const guard = useRef(false);
  async function run(action: () => Promise<void>) {
    if (guard.current) return;
    guard.current = true; setBusy(true); setError("");
    try { await action(); } catch (e) { setError((e as Error).message); } finally { guard.current = false; setBusy(false); }
  }
  const signIn = () => run(async () => {
    const result = await post<StaffToken | { pinChangeRequired: true }>("/api/staff/sign-in", { code, pin });
    if ("pinChangeRequired" in result) { setPin(""); throw new Error("初期パスのままです。受付・会計の端末でパスを変更してから操作してください。"); }
    setStaff(result); setCode(""); setPin(""); setStep("actions");
  }).finally(() => setPin(""));
  // 操作が終わったら担当者を外す。外せなくても有効期限で切れるので、結果は待たない。
  const release = () => { if (staff) void post("/api/staff/sign-out", { staffToken: staff.token }).catch(() => undefined); setStaff(null); setStep("idle"); };
  const reprint = () => run(async () => {
    const result = await post<{ printJobId?: string }>(`/api/orders/${order.id}/reprint`, { staffToken: staff?.token });
    release(); onReprinted(result.printJobId ?? null);
  });
  const cancel = () => run(async () => {
    await post(`/api/orders/${order.id}/cancel`, { reason: CANCEL_REASON, staffToken: staff?.token });
    release(); onFinished();
  });
  const valid = staffCodeSchema.safeParse(code).success && staffPinSchema.safeParse(pin).success;
  return <div className="ticket-trouble" role="alert">
    <p className="ticket-trouble-title"><AlertTriangle size={28}/><b>番号札を印刷できませんでした</b></p>
    <p>お手数ですが、<b>近くのスタッフをお呼びください。</b><br/>上の呼出番号はスタッフが来るまでこのまま表示されます。</p>
    <button type="button" className="secondary" disabled={!online} onClick={() => { setError(""); setStep("sign-in"); }}><UserRound size={18}/>スタッフ用（IDとパスを入力）</button>
    <ConfirmDialog open={step === "sign-in"} title="担当者のIDとパスを入力してください" confirmLabel="操作を選ぶ" busy={busy} confirmDisabled={!valid || !online}
      onCancel={() => { setStep("idle"); setCode(""); setPin(""); }} onConfirm={signIn}>
      <form className="staff-sign-in" onSubmit={e => { e.preventDefault(); if (valid) void signIn(); }}>
        <label className="modal-field">ID<NumericInput label="ID" kind="code" value={code} onChange={setCode} autoFocus/></label>
        <label className="modal-field">パス<NumericInput label="パス" kind="code" value={pin} onChange={setPin} password/></label>
        <button type="submit" hidden/>
      </form>
      <Keypad/>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
    <ConfirmDialog open={step === "actions"} title={`呼出番号 ${order.callNumber} の対応（担当：${staff?.staffName ?? ""}）`} confirmLabel="番号札を再印刷" cancelLabel="やめる" busy={busy} confirmDisabled={!online}
      onCancel={release} onConfirm={reprint}>
      <p>{problem && PROBLEM[problem] ? PROBLEM[problem] : "印刷できませんでした（用紙切れ・カバーの開き・電源など）。"}プリンタを確かめてから再印刷してください。</p>
      {step === "actions" && staff && <KioskPrinterStatus staffToken={staff.token}/>}
      <div className="ticket-trouble-actions">
        <button type="button" className="secondary" disabled={busy || !online} onClick={() => setStep("cancel")}>注文をキャンセル</button>
        {/* すぐには戻さず、お客様に呼出番号を大きく見せてから戻る（番号札がないので、控えてもらう）。 */}
        <button type="button" className="secondary" disabled={busy} onClick={() => { release(); setStep("number"); }}>番号を伝えて注文画面に戻る</button>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
    <ConfirmDialog open={step === "cancel"} title={`呼出番号 ${order.callNumber} をキャンセルしますか？`} confirmLabel="キャンセルする" cancelLabel="戻る" busy={busy} confirmDisabled={!online}
      onCancel={() => setStep("actions")} onConfirm={cancel}>
      <p>厨房にも取り消しが伝わり、登録した残数は戻ります。お客様には、もう一度注文していただくようご案内ください。</p>
      {error && <p className="alert" role="alert">{error}</p>}
    </ConfirmDialog>
    {step === "number" && <NumberNotice callNumber={order.callNumber} onDone={onFinished}/>}
  </div>;
}
