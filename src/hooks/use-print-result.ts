"use client";
import { useEffect, useState } from "react";
import { post } from "@/components/session";

/** プリンタの問い合わせ間隔（数秒）と印刷にかかる時間を見込んで、この時間たっても印刷されなければ失敗として扱う。 */
export const PRINT_WAIT_MS = 30_000;
const POLL_MS = 2_000;
export type PrintResult = "none" | "printing" | "done" | "failed";
/**
 * 番号札の印刷予約が印刷できたか。予約がないときは none。
 * 失敗（用紙切れなど）が返ったとき、または PRINT_WAIT_MS たっても印刷されないとき（プリンタの電源・接続）は failed。
 */
export function usePrintResult(jobId: string | null) {
  const [result, setResult] = useState<PrintResult>(jobId ? "printing" : "none");
  useEffect(() => {
    setResult(jobId ? "printing" : "none");
    if (!jobId) return;
    let stopped = false, timer: ReturnType<typeof setTimeout>;
    const started = Date.now();
    const check = async () => {
      try {
        const { status } = await post<{ status: string }>("/api/printer/jobs", { jobId });
        if (stopped) return;
        if (status === "done") { setResult("done"); return; }
        if (status === "failed") { setResult("failed"); return; }
      } catch { /* 通信できない間も、時間切れまでは確かめ続ける */ }
      if (stopped) return;
      if (Date.now() - started >= PRINT_WAIT_MS) { setResult("failed"); return; }
      timer = setTimeout(check, POLL_MS);
    };
    timer = setTimeout(check, POLL_MS);
    return () => { stopped = true; clearTimeout(timer); };
  }, [jobId]);
  return result;
}
