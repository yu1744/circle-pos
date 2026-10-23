"use client";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { ConfirmDialog } from "./ui";

/** PWAでも現在のURLをブラウザから読み直す。ログイン情報・端末設定は消さない。 */
export function ReloadButton({ inMenu = false }: { inMenu?: boolean }) {
  const [confirming, setConfirming] = useState(false);
  return <>
    <button type="button" className={inMenu ? "secondary" : "topbar-action"} aria-label="アプリを更新" title="アプリを更新" onClick={() => setConfirming(true)}>
      <RefreshCw size={18}/><span>{inMenu ? "アプリを更新" : "更新"}</span>
    </button>
    <ConfirmDialog open={confirming} title="アプリを更新しますか？" confirmLabel="更新する" compact onCancel={() => setConfirming(false)} onConfirm={() => window.location.reload()}>
      <p>現在の画面を読み直します。保存していない入力内容は失われます。</p>
    </ConfirmDialog>
  </>;
}
