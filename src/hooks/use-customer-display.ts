"use client";
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";
import { post } from "@/components/session";
import { DEFAULT_DISPLAY_ID, DISPLAY_OFF, customerDisplayOf, customerViewOf, displayIdSchema, viewKey, type CustomerDisplayState, type CustomerDisplayView } from "@/lib/customer-display/domain";
import type { Order } from "@/types/order";

/** 入力が止まってから送るまでの時間（現金のお預かりを打つたびに書き込まないように）。 */
const PUBLISH_DELAY_MS = 300;
const STORAGE_KEY = "pos.customerDisplay";
const IDLE: CustomerDisplayView = { phase: "idle" };

/**
 * この端末のお客様表示の ID。URL の ?display=2 で選ぶと、この端末に覚える（次から URL に付けなくてよい）。
 * 受付・会計では ?display=off で、この端末からは送らないようにできる。読み込むまでは null。
 */
export function useCustomerDisplayId() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("display");
    let stored: string | null = null;
    try {
      if (fromUrl !== null && (fromUrl === DISPLAY_OFF || displayIdSchema.safeParse(fromUrl).success)) localStorage.setItem(STORAGE_KEY, fromUrl);
      stored = localStorage.getItem(STORAGE_KEY);
    } catch { stored = fromUrl; /* 覚えられない端末でも、URL の指定はそのまま使う */ }
    setId(stored === DISPLAY_OFF || (stored && displayIdSchema.safeParse(stored).success) ? stored : DEFAULT_DISPLAY_ID);
  }, []);
  return id;
}

// 送る内容は画面（注文の明細）ごとではなく、端末に1つだけ持つ。注文を切り替えると明細が作り直され、
// 「前の注文を片付ける（idle）」と「次の注文を出す」が続けて来るので、まとめて後のほうだけを送る。
let pending: { displayId: string; view: CustomerDisplayView } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<void> = Promise.resolve();
const sent = new Map<string, string>();
function schedule(displayId: string, view: CustomerDisplayView) {
  pending = { displayId, view };
  clearTimeout(timer);
  timer = setTimeout(() => {
    const next = pending; pending = null;
    if (!next) return;
    // 前に送ったものが届いてから送る（順番が入れ替わって古い表示が残らないように）。
    queue = queue.then(async () => {
      const key = viewKey(next.view);
      if (sent.get(next.displayId) === key) return;
      try { await post("/api/customer-display", next); sent.set(next.displayId, key); }
      catch { /* お客様表示は補助なので、送れなくても会計は止めない。次に内容が変わったときに送り直す。 */ }
    });
  }, PUBLISH_DELAY_MS);
}

/**
 * 受付・会計の明細から、お客様表示へ今の注文を送る。内容が変わったときだけ送る。
 * cash は現金のダイアログに入れたお預かり金額（ダイアログを閉じているときは null）。
 * 明細を閉じたら（一覧に戻る・受け渡し完了・画面を離れる）、「いらっしゃいませ」に戻す。
 */
export function usePublishCustomerDisplay(order: Order | null | undefined, cash: string | null) {
  const displayId = useCustomerDisplayId();
  const view = customerViewOf(order, cash);
  const key = viewKey(view);
  useEffect(() => {
    if (!displayId || displayId === DISPLAY_OFF) return;
    schedule(displayId, view);
    // view は key と同じ内容なので、key が変わったときだけ送る。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayId, key]);
  useEffect(() => {
    if (!displayId || displayId === DISPLAY_OFF) return;
    return () => schedule(displayId, IDLE);
  }, [displayId]);
}

/** お客様表示の端末で、受付・会計から送られた内容を受け取る。 */
export function useCustomerDisplay(displayId: string | null) {
  const [state, setState] = useState<{ data: CustomerDisplayState | null; loading: boolean; error: string }>({ data: null, loading: true, error: "" });
  useEffect(() => {
    if (!displayId) return;
    return onSnapshot(doc(firebaseClient().db, "customerDisplays", displayId),
      snapshot => setState({ data: customerDisplayOf(snapshot.data()), loading: false, error: "" }),
      error => setState({ data: null, loading: false, error: `お会計の内容を受け取れません（${error.code}）。接続・権限を確認してください。` }));
  }, [displayId]);
  return state;
}
