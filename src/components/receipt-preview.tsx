"use client";
import type { StoreSettings } from "@/lib/store/domain";
import { RECEIPT_LOGOS } from "@/lib/printer/logo";
import type { RasterImage } from "@/lib/printer/raster";
import { RasterCanvas } from "./raster-canvas";

const SAMPLE = [["焼きそば ×2", "¥800"], ["ラムネ ×1", "¥150"]] as const;
/**
 * 店舗の情報とロゴを入れたレシートの見本（80mm 紙・印字幅 576 ドットのおおよその見た目）。入力中の内容をそのまま映す。
 * 品目と金額は見本の値。末尾の「Powered by」はレシートプリンタと同じく入れる。
 */
export function ReceiptPreview({ store, logo, poweredBy = true }: { store: StoreSettings; logo: RasterImage | null; poweredBy?: boolean }) {
  return <figure className="receipt-preview">
    <div className="receipt-preview-paper" aria-label="レシートの見本">
      {logo ? <RasterCanvas className="receipt-preview-logo" image={logo} label="店舗ロゴ"/> : <p className="receipt-preview-name">{store.name || "（店名）"}</p>}
      <p className="receipt-preview-band">レシート</p>
      <dl>{SAMPLE.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}<div className="total"><dt>合計</dt><dd>¥950</dd></div></dl>
      <div className="receipt-preview-store">
        {store.name && <b>{store.name}</b>}
        {store.address.filter(Boolean).map((line, i) => <span key={i}>{line}</span>)}
        {store.tel && <span>TEL {store.tel}</span>}
        {store.url && <span>{store.url}</span>}
        {store.registrationNumber && <span>登録番号 {store.registrationNumber}</span>}
      </div>
      {poweredBy && <div className="receipt-preview-powered"><small>Powered by</small><RasterCanvas className="receipt-preview-powered-logo" image={RECEIPT_LOGOS.poweredBy} label="SoLaLabs"/></div>}
    </div>
    <figcaption>見本です（品目と金額は例）。ロゴは印字される白黒の点で表示しています。</figcaption>
  </figure>;
}
