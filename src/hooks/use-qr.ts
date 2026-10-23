"use client";
import { useEffect, useRef, useState } from "react";
import { scannedChar } from "@/lib/devices/domain";
import { playSound, unlockSound } from "@/lib/sound";

/**
 * QRリーダー（キーボードとして文字を送ってくる機器）の読み取り。カーソルがどこにあっても読む。
 * 人の入力と分けるため、文字が KEY_GAP_MS 以内の間隔で続けて届いたもの（人は続けてこの速さでは打てない）を読み取りとして扱う。
 * 終わりは Enter・Tab（リーダーの設定で付けるもの）。付けない設定のリーダーでも、4文字以上なら届かなくなったところで終わりとする。
 * 読み取りと分かったら、それ以降の文字は入力欄に入れず、最初の1文字で入力欄に入ってしまった分も元に戻す
 * （続けて読み取っても、検索欄に「01」「20」が足されて「0120」にならないように）。
 * iPad では機器がつながっているかをブラウザから確かめられないので、最後に読み取った時刻を接続の目安として残す。
 */
const KEY_GAP_MS = 50;
const END_IDLE_MS = 150;
const MIN_LENGTH = 2;
const MIN_LENGTH_WITHOUT_END_KEY = 4;
const STORAGE_KEY = "krc-qr-last-scan";
const EVENT = "krc-qr-scan";
export type Scan = { at: number; text: string };

type Snapshot = { element: HTMLInputElement | HTMLTextAreaElement; value: string } | null;
/** 入力欄の値を、React にも伝わる形で書き戻す。 */
function restore(snapshot: Snapshot) {
  if (!snapshot || snapshot.element.value === snapshot.value) return;
  const prototype = snapshot.element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(snapshot.element, snapshot.value);
  snapshot.element.dispatchEvent(new Event("input", { bubbles: true }));
}
function snapshotOf(element: Element | null): Snapshot {
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? { element, value: element.value } : null;
}

export function useQrScanner(onScan: (text: string) => void, enabled = true, feedback = false) {
  const latest = useRef(onScan);
  latest.current = onScan;
  useEffect(() => {
    if (!enabled) return;
    let buffer = "", last = -Infinity, burst = false, snapshot: Snapshot = null, idle: ReturnType<typeof setTimeout> | undefined;
    const reset = () => { buffer = ""; burst = false; snapshot = null; clearTimeout(idle); };
    const finish = () => {
      const text = buffer, before = snapshot;
      reset();
      restore(before);
      if (feedback) { unlockSound(); playSound("scan"); }
      recordScan(text); latest.current(text);
    };
    const listener = (event: KeyboardEvent) => {
      const now = event.timeStamp;
      if (event.key === "Enter" || event.key === "Tab") {
        if (burst && buffer.length >= MIN_LENGTH && now - last <= END_IDLE_MS) { event.preventDefault(); event.stopPropagation(); finish(); }
        else reset();
        return;
      }
      const char = scannedChar(event);
      if (char === null) return;
      if (now - last > KEY_GAP_MS) {
        // 新しい入力の始まり。リーダーだった場合に戻せるよう、この時点の入力欄の値を控える。
        reset(); buffer = char; snapshot = snapshotOf(document.activeElement);
      } else {
        buffer += char;
        if (!burst) {
          burst = true;
          // 日本語入力（IME）で変換中の文字になっていたら、入力欄から外して確定させてから戻す。
          if (event.isComposing || event.key === "Process") (snapshot?.element ?? (document.activeElement as HTMLElement | null))?.blur();
          const before = snapshot;
          setTimeout(() => restore(before), 0);
        }
      }
      last = now;
      if (burst) { event.preventDefault(); event.stopPropagation(); }
      clearTimeout(idle);
      idle = setTimeout(() => { if (burst && buffer.length >= MIN_LENGTH_WITHOUT_END_KEY) finish(); else reset(); }, END_IDLE_MS);
    };
    window.addEventListener("keydown", listener, true);
    return () => { window.removeEventListener("keydown", listener, true); clearTimeout(idle); };
  }, [enabled, feedback]);
}

function recordScan(text: string) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ at: Date.now(), text: text.slice(0, 200) } satisfies Scan)); } catch { /* 保存できなくても読み取りは続ける */ }
  window.dispatchEvent(new Event(EVENT));
}
/** この端末で最後に読み取った内容。ほかのタブ・画面で読み取っても更新する。 */
export function useLastScan() {
  const [scan, setScan] = useState<Scan | null>(null);
  useEffect(() => {
    const load = () => { try { setScan(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")); } catch { setScan(null); } };
    load();
    window.addEventListener(EVENT, load); window.addEventListener("storage", load);
    return () => { window.removeEventListener(EVENT, load); window.removeEventListener("storage", load); };
  }, []);
  return scan;
}
