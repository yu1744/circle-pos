"use client";
import { useCallback, useEffect, useMemo, useState } from "react";

function utter(text: string) {
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "ja-JP"; utterance.rate = 1;
  const voice = window.speechSynthesis.getVoices().find(v => v.lang.replace("_", "-").startsWith("ja"));
  if (voice) utterance.voice = voice;
  window.speechSynthesis.speak(utterance);
}
/**
 * 呼出番号の音声案内。ブラウザは操作なしの自動再生を止めるため、設定を保存して復元すると
 * 「オン」表示のまま無音になる。読み込みのたびに必ずオフから始め、オンにする操作の中で最初に発話する。
 * これで「オン」と表示されているときは必ず鳴る。
 */
export function useSpeech() {
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(false);
  useEffect(() => { if ("speechSynthesis" in window) setSupported(true); }, []);
  const speak = useCallback((text: string) => { if (supported && enabled) utter(text); }, [supported, enabled]);
  const toggle = useCallback(() => {
    if (!supported) return;
    if (enabled) window.speechSynthesis.cancel(); else utter("音声案内を開始します。");
    setEnabled(!enabled);
  }, [supported, enabled]);
  return useMemo(() => ({ supported, enabled, speak, toggle }), [supported, enabled, speak, toggle]);
}
