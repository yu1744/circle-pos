"use client";
import { useEffect, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { useSoundUnlock } from "@/lib/sound";

/** ブラウザが音を再生できる状態を表示する（端末本体の消音・音量は判定できない）。 */
export function SoundStatus() {
  const ready = useSoundUnlock();
  const [supported, setSupported] = useState(true);
  useEffect(() => {
    setSupported(!!(window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext));
  }, []);
  const label = !supported ? "非対応" : ready ? "有効" : "待機";
  const description = !supported ? "このブラウザは通知音に対応していません。" : ready
    ? "通知音を再生できます。端末本体の音量・消音設定もご確認ください。"
    : "画面の操作やキー入力で通知音が有効になります。";
  const Icon = ready ? Volume2 : VolumeX;
  return <span className={`sound-status device-badge ${ready ? "ok" : "off"}`} role="status" aria-label={`通知音：${label}`} title={description}>
    <Icon size={15} aria-hidden="true"/><span className="sound-status-label">通知音</span><span className="sound-status-short" aria-hidden="true">音</span>{label}
  </span>;
}
