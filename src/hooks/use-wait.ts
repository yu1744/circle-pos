"use client";
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";
import { estimateWaitMinutes, type WaitSample } from "@/lib/wait/domain";
import { useLive } from "./use-live";

/** 調理完了までの待ち時間の目安（分）。空いているとき・記録が足りないときは null。 */
export function useWaitEstimate() {
  const calls = useLive("calls");
  const [samples, setSamples] = useState<WaitSample[]>([]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => onSnapshot(doc(firebaseClient().db, "waitStats", "current"), snapshot => setSamples((snapshot.get("samples") ?? []) as WaitSample[]), () => setSamples([])), []);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(timer); }, []);
  const queued = calls.data.filter(c => c.status === "queued").length;
  return calls.error ? null : estimateWaitMinutes(samples, queued, now);
}
