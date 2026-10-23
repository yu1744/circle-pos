"use client";
import { useEffect, useRef } from "react";
import type { StoreSettings } from "@/lib/store/domain";
import { RECEIPT_LOGOS } from "@/lib/printer/logo";
import { rasterPixels, type RasterImage } from "@/lib/printer/raster";

/** 印刷する白黒の点を、そのまま canvas に描く（レシートに印字される見た目）。 */
function RasterCanvas({ image, label, className }: { image: RasterImage; label: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current, context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const pixels = context.createImageData(image.width, image.height), black = rasterPixels(image);
    for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4, value = black(x, y) ? 0 : 255;
      pixels.data[i] = value; pixels.data[i + 1] = value; pixels.data[i + 2] = value; pixels.data[i + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
  }, [image]);
  return <canvas ref={ref} className={className} width={image.width} height={image.height} role="img" aria-label={label}/>;
}

const SAMPLE = [["焼きそば ×2", "¥800"], ["ラムネ ×1", "¥150"]] as const;
/**
 * 店舗の情報とロゴを入れたレシートの見本（80mm 紙・印字幅 576 ドットのおおよその見た目）。入力中の内容をそのまま映す。
 * 品目と金額は見本の値。末尾の「Powered by」はレシートプリンタと同じく入れる。
 */
export function ReceiptPreview({ store, logo }: { store: StoreSettings; logo: string | null }) {
  return <figure className="receipt-preview">
    <div className="receipt-preview-paper" aria-label="レシートの見本">
      {logo ? <img className="receipt-preview-logo" src={logo} alt="店舗ロゴ"/> : <p className="receipt-preview-name">{store.name || "（店名）"}</p>}
      <p className="receipt-preview-band">レシート</p>
      <dl>{SAMPLE.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}<div className="total"><dt>合計</dt><dd>¥950</dd></div></dl>
      <div className="receipt-preview-store">
        {store.name && <b>{store.name}</b>}
        {store.address.filter(Boolean).map((line, i) => <span key={i}>{line}</span>)}
        {store.tel && <span>TEL {store.tel}</span>}
        {store.url && <span>{store.url}</span>}
        {store.registrationNumber && <span>登録番号 {store.registrationNumber}</span>}
      </div>
      <div className="receipt-preview-powered"><small>Powered by</small><RasterCanvas className="receipt-preview-powered-logo" image={RECEIPT_LOGOS.poweredBy} label="SoLaLabs"/></div>
    </div>
    <figcaption>見本です（品目と金額は例）。ロゴは印字される白黒の点で表示しています。</figcaption>
  </figure>;
}
