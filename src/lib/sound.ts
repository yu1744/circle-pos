"use client";
import { useEffect, useRef, useState } from "react";

/**
 * 画面の効果音。読み上げは周りの騒がしさで聞き取れないので、注意を引く短い音だけを鳴らす。
 * 音はその場で合成する（音声ファイルを持たない）。ブラウザは画面に一度触れるまで音を出させないので、
 * 最初の操作で鳴らせるようにする（useSoundUnlock）。鳴らせない間は何もしない。
 */
export type SoundKind = "chime" | "complete" | "scan" | "coupon" | "error" | "relay" | "alert";
/** [周波数(Hz), 鳴り始め(秒), 長さ(秒)] の並び。 */
const TONES: Record<SoundKind, { wave: OscillatorType; volume: number; notes: [number, number, number][] }> = {
  // 機器の異常・お客様端末のエラー：読み取り音と区別できる、はっきりした3音。
  alert: { wave: "square", volume: 0.6, notes: [[880, 0, 0.25], [660, 0.35, 0.25], [880, 0.7, 0.4]] },
  // 呼出表示：「ピンポーン」（ミ→ド）。遠くでも気づけるよう長めに響かせる。
  chime: { wave: "sine", volume: 0.7, notes: [[659.25, 0, 1.1], [523.25, 0.5, 1.6]] },
  // 注文完了：明るい3音（ド→ミ→ソ）。
  complete: { wave: "sine", volume: 0.55, notes: [[523.25, 0, 0.22], [659.25, 0.12, 0.22], [783.99, 0.24, 0.6]] },
  // QR の読み取り：はっきりした「ピッ」。QR リーダー本体の電子音は小さくて聞こえないので、端末からも同じ役目の音を出す。
  scan: { wave: "square", volume: 0.8, notes: [[2093, 0, 0.22]] },
  // クーポンが使えた：高めの2音。
  coupon: { wave: "sine", volume: 0.6, notes: [[1046.5, 0, 0.12], [1567.98, 0.11, 0.35]] },
  // 読めない・使えない：低い2音。
  error: { wave: "triangle", volume: 0.75, notes: [[311.13, 0, 0.18], [233.08, 0.17, 0.32]] },
  // スマホの決済待機に依頼が届いた：上がっていく3音。
  relay: { wave: "sine", volume: 0.7, notes: [[880, 0, 0.16], [1174.66, 0.15, 0.16], [1567.98, 0.3, 0.45]] },
};

let audio: AudioContext | null = null;
function context() {
  if (typeof window === "undefined") return null;
  const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return null;
  audio ??= new Context();
  return audio;
}
/** 音を出せるようにする（画面に触れたときに呼ぶ）。 */
export function unlockSound() {
  const value = context();
  if (value?.state === "suspended") void value.resume();
}
/** いま音を出せるか。 */
export function soundReady() { return context()?.state === "running"; }

/**
 * 音を鳴らす。まだ音を出せない状態（画面を開いた直後）でも、キー入力やタップの最中なら、音を出せるようにしてから鳴らす
 * （QR リーダーの入力もキー入力なので、開いて最初の読み取りから鳴る）。鳴らせないときは何もしない。
 */
export function playSound(kind: SoundKind) {
  const value = context();
  if (!value) return false;
  if (value.state === "running") { schedule(value, kind); return true; }
  if (value.state !== "suspended") return false;
  void value.resume().then(() => { if (value.state === "running") schedule(value, kind); }).catch(() => undefined);
  return true;
}
const outputs = new WeakMap<AudioContext, DynamicsCompressorNode>();
function output(value: AudioContext) {
  let compressor = outputs.get(value);
  if (!compressor) {
    compressor = value.createDynamicsCompressor();
    compressor.threshold.value = -6; compressor.knee.value = 8; compressor.ratio.value = 8;
    compressor.attack.value = 0.003; compressor.release.value = 0.15;
    const gain = value.createGain(); gain.gain.value = 1.4;
    compressor.connect(gain).connect(value.destination);
    outputs.set(value, compressor);
  }
  return compressor;
}
function schedule(value: AudioContext, kind: SoundKind) {
  const tone = TONES[kind], start = value.currentTime + 0.02;
  for (const [frequency, at, length] of tone.notes) {
    const oscillator = value.createOscillator(), gain = value.createGain();
    oscillator.type = tone.wave; oscillator.frequency.value = frequency;
    // すぐ立ち上げて、なめらかに消す（プツッという音を出さない）。
    gain.gain.setValueAtTime(0.0001, start + at);
    gain.gain.exponentialRampToValueAtTime(tone.volume, start + at + 0.012);
    gain.gain.setValueAtTime(tone.volume, start + at + Math.min(0.24, length * 0.55));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + at + length);
    oscillator.connect(gain).connect(output(value));
    oscillator.start(start + at); oscillator.stop(start + at + length + 0.05);
  }
}

/** 画面に最初に触れたときに音を出せるようにする。ready は音を出せる状態か。 */
export function useSoundUnlock() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const update = () => setReady(soundReady());
    const unlock = () => { unlockSound(); window.setTimeout(update, 50); };
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    context()?.addEventListener("statechange", update);
    update();
    return () => { window.removeEventListener("pointerdown", unlock, true); window.removeEventListener("keydown", unlock, true); context()?.removeEventListener("statechange", update); };
  }, []);
  return ready;
}

/** 表示中の重要通知は1回だけ鳴らす。解消後に再発した通知はもう一度知らせる。 */
export function useNotificationSound(keys: string[]) {
  const ready = useSoundUnlock();
  const sounded = useRef(new Set<string>());
  useEffect(() => {
    const active = new Set(keys);
    for (const key of sounded.current) if (!active.has(key)) sounded.current.delete(key);
    if (ready && keys.some(key => !sounded.current.has(key)) && playSound("alert")) {
      keys.forEach(key => sounded.current.add(key));
    }
  }, [keys, ready]);
}
