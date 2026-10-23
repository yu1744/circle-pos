"use client";
import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Dialog } from "./ui";
import { couponCodeFromQr } from "@/lib/coupons/domain";

type Detector = { detect: (image: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

/** カメラ画像は端末内で読み取る。閉じたとき・読み取り後は全トラックを停止する。 */
export function CameraQrButton({ label, title, parse, onRead, disabled = false, facingMode = "environment" }: {
  label: string; title: string; parse: (text: string) => string | null; onRead: (code: string) => void; disabled?: boolean; facingMode?: "user" | "environment";
}) {
  const [open, setOpen] = useState(false), [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const callbacks = useRef({ parse, onRead });
  callbacks.current = { parse, onRead };
  useEffect(() => {
    if (!open) return;
    let stopped = false, stream: MediaStream | null = null, timer: ReturnType<typeof setTimeout>;
    const stop = () => { stream?.getTracks().forEach(track => track.stop()); if (video.current) video.current.srcObject = null; };
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("この端末ではカメラを利用できません。HTTPSで開くか、QRリーダー・手入力をご利用ください。");
        const captured = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 } }, audio: false });
        stream = captured;
        if (stopped) { stop(); return; }
        const element = video.current;
        if (!element) { stop(); return; }
        element.srcObject = captured;
        await element.play();
        const NativeDetector = (window as unknown as { BarcodeDetector?: new (options: { formats: string[] }) => Detector }).BarcodeDetector;
        let detector: Detector | null = null;
        if (NativeDetector) { try { detector = new NativeDetector({ formats: ["qr_code"] }); } catch { /* JSの読み取りに切り替える。 */ } }
        const decode = detector ? null : (await import("jsqr")).default;
        const canvas = document.createElement("canvas"), context = canvas.getContext("2d", { willReadFrequently: true });
        const scan = async () => {
          if (stopped) return;
          try {
            let text = "";
            if (element.readyState >= 2 && element.videoWidth) {
              if (detector) text = (await detector.detect(element))[0]?.rawValue ?? "";
              else if (decode && context) {
                const scale = Math.min(1, 720 / element.videoWidth);
                canvas.width = Math.round(element.videoWidth * scale); canvas.height = Math.round(element.videoHeight * scale);
                context.drawImage(element, 0, 0, canvas.width, canvas.height);
                text = decode(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" })?.data ?? "";
              }
            }
            if (stopped) return;
            if (text) {
              const code = callbacks.current.parse(text);
              if (typeof code === "string" && code) { stop(); setOpen(false); callbacks.current.onRead(code); return; }
              setError("対象のQRコードではありません。担当者カード・クーポン券を確認してください。");
            }
          } catch { /* フレームの切り替わり中は次の画像で再試行する。 */ }
          if (!stopped) timer = setTimeout(scan, 160);
        };
        void scan();
      } catch (cause) {
        if (!stopped) {
          stop();
          setError(cause instanceof DOMException && cause.name === "NotAllowedError" ? "カメラの使用が許可されていません。ブラウザのカメラ設定を確認するか、QRリーダー・手入力をご利用ください。" : cause instanceof DOMException && cause.name === "NotFoundError" ? "カメラが見つかりません。QRリーダー・手入力をご利用ください。" : cause instanceof Error ? cause.message : "カメラを起動できませんでした。");
        }
      }
    };
    void start();
    return () => { stopped = true; clearTimeout(timer); stop(); };
  }, [open, facingMode]);
  return <>
    <button type="button" className="secondary camera-qr-button" disabled={disabled} onClick={() => { setError(""); setOpen(true); }}><Camera size={20}/>{label}</button>
    <Dialog open={open} title={title} onClose={() => setOpen(false)}>
      <div className="camera-qr-content"><p>QRコードをカメラに映してください。</p><video ref={video} autoPlay playsInline muted aria-label="QR読み取り用のカメラ"/>{error && <p className="alert" role="alert">{error}</p>}<button type="button" className="secondary" onClick={() => setOpen(false)}>カメラを閉じる</button></div>
    </Dialog>
  </>;
}

export function CouponCameraQrButton({ onRead, disabled }: { onRead: (code: string) => void; disabled?: boolean }) {
  return <CameraQrButton label="クーポンQRをカメラで読み取る" title="クーポン券を読み取る" parse={couponCodeFromQr} onRead={onRead} disabled={disabled}/>;
}
