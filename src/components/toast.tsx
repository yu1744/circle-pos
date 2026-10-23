"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/**
 * 画面の右上に重ねて出すお知らせ（エラー・注意・完了）。本文の上に差し込まないので、下の一覧や入力欄の高さを削らない。
 * どこに置いても同じ場所（右上の重ね置き）に出る。error・warning は閉じるか状態が直るまで残し、success は autoHide ミリ秒で消す。
 * ダイアログの中のエラーは、その場で読めるよう今までどおりダイアログの中に出す（これは画面の上のお知らせ用）。
 */
type Tone = "error" | "warning" | "success";
const STACK_ID = "toast-stack";
function stack() {
  const dialogs = document.querySelectorAll<HTMLDialogElement>("dialog[open]");
  const host = dialogs[dialogs.length - 1] ?? document.body;
  const existing = host.querySelector<HTMLDivElement>(":scope > .toast-stack");
  if (existing) return existing;
  if (host !== document.body) {
    const element = document.createElement("div"); element.className = "toast-stack"; host.appendChild(element); return element;
  }
  let element = document.getElementById(STACK_ID);
  if (!element) {
    element = document.createElement("div");
    element.id = STACK_ID; element.className = "toast-stack";
    document.body.appendChild(element);
  }
  return element;
}

export function Toast({ tone = "error", children, onClose, autoHide }: { tone?: Tone; children: ReactNode; onClose?: () => void; autoHide?: number }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const update = () => setTarget(stack());
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
    return () => observer.disconnect();
  }, []);
  // 閉じる関数は描画のたびに作り直されることがあるので、最新のものを ref で持ち、タイマーは出たときに1回だけ始める
  // （新しいお知らせは key を変えて出し直す）。
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!autoHide) return;
    const timer = setTimeout(() => close.current?.(), autoHide);
    return () => clearTimeout(timer);
  }, [autoHide]);
  if (!target) return null;
  return createPortal(<div className={`toast ${tone}`} role={tone === "success" ? "status" : "alert"}>
    <div className="toast-body">{children}</div>
    {onClose && <button type="button" className="toast-close" aria-label="お知らせを閉じる" onClick={onClose}><X size={18}/></button>}
  </div>, target);
}

/** 保存したデータの状態を変えずに、完了通知だけを閉じる共通コンポーネント。 */
export function SuccessToast({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(true);
  return visible ? <Toast tone="success" onClose={() => setVisible(false)} autoHide={6000}>{children}</Toast> : null;
}
