"use client";
import { useState } from "react";
import { QrCode } from "lucide-react";
import type { StoreSettings } from "@/lib/store/domain";
import { POWERED_BY } from "@/lib/printer/powered-by";
import type { RasterImage } from "@/lib/printer/raster";
import { SurveyReceiptNote } from "./survey-receipt-note";
import { RasterCanvas } from "./raster-canvas";
import { paymentRows } from "@/lib/printer/payment-layout";

const SAMPLE = [["焼きそば ×2", "¥800"], ["ラムネ ×1", "¥150"]] as const;
/**
 * 店舗の情報とロゴを入れたレシートの見本（80mm 紙・印字幅 576 ドットのおおよその見た目）。入力中の内容をそのまま映す。
 * 品目と金額は見本の値。末尾の「Powered by」はレシートプリンタと同じく入れる。
 */
export function ReceiptPreview({ store, logo, poweredBy = true }: { store: StoreSettings; logo: RasterImage | null; poweredBy?: boolean }) {
  const [kind, setKind] = useState("sale");
  const kinds = [["sale", "レシート"], ["ticket", "番号札"], ["receipt", "領収書"], ["coupon", "クーポン"], ["campaign", "購入時発券"], ["lottery", "抽選当選券"]] as const;
  const title = kinds.find(([key]) => key === kind)![1];
  return <figure className="receipt-preview">
    <label className="print-preview-picker">見本の種類<select value={kind} onChange={event => setKind(event.target.value)}>{kinds.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <div className="receipt-preview-paper" aria-label={`${title}の見本`}>
      {logo ? <RasterCanvas className="receipt-preview-logo" image={logo} label="店舗ロゴ"/> : <p className="receipt-preview-name">{store.name || "（店名）"}</p>}
      <p className="receipt-preview-band">{title}</p>
      {kind === "ticket" && <><p>あなたの呼出番号</p><strong className="receipt-preview-number">A-01</strong></>}
      {kind === "receipt" && <><p>＿＿＿＿＿＿＿＿ 様</p><strong className="receipt-preview-amount">¥950（税込）</strong><p>但し お品代として<br/>上記正に領収いたしました</p></>}
      {["coupon", "campaign", "lottery"].includes(kind) ? <><strong className="receipt-preview-amount">100円引きクーポン</strong>{kind !== "coupon" && <p className="receipt-preview-amount"><b>{kind === "lottery" ? "この会計で使用できます" : "この会計では使用できません"}</b></p>}<p>{kind === "lottery" ? "抽選に当選しました" : "次回のお会計で使えます"}</p><p>{kind === "lottery" ? "発券した注文のお会計にも使用できます" : "500円以上のお買い上げで使用可"}<br/>有効期限：2026年12月31日</p><QrCode className="receipt-preview-qr" size={80} aria-label="QRコードの配置見本"/><p>CPN-XXXX-XXXX-XXXX</p></> : <>
        <dl>{SAMPLE.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}<div className="total"><dt>合計（税込）</dt><dd>¥950</dd></div><div><dt>8%対象</dt><dd>¥950（内消費税 ¥70）</dd></div></dl>
        {kind === "ticket" ? <><p>番号が呼ばれたら受付へお越しください<br/>お会計は商品のお受け取り時です</p><div className="receipt-preview-payments">{paymentRows(store.paymentMethods).map((image, index) => <RasterCanvas key={index + image.data} className="receipt-preview-payment-row" image={image} label={`利用できる決済のマーク ${index + 1}行目`}/>)}</div><QrCode className="receipt-preview-qr" size={80} aria-label="QRコードの配置見本"/><p><SurveyReceiptNote hasQr/></p></> : <p>お支払い：現金<br/>2026年10月23日 12:00<br/>番号：A-01</p>}
      </>}
      <div className="receipt-preview-store">
        {store.name && <b>{store.name}</b>}
        {store.seller && <span>{store.seller}</span>}
        {store.address.filter(Boolean).map((line, i) => <span key={i}>{line}</span>)}
        {store.tel && <span>TEL {store.tel}</span>}
        {store.email && <span>{store.email}</span>}
        {store.url && <span>{store.url}</span>}
        {store.contact && <span>担当 {store.contact}</span>}
        {(kind === "sale" || kind === "receipt") && store.registrationNumber && <span>登録番号 {store.registrationNumber}</span>}
      </div>
      {store.receiptMessage && <p className="receipt-message">{store.receiptMessage}</p>}
      {poweredBy && <div className="receipt-preview-powered"><small>Powered by</small><RasterCanvas className="receipt-preview-powered-logo" image={POWERED_BY.logo} label="SoLaLabs"/>{store.poweredByMessage && <small className="receipt-preview-powered-message">{store.poweredByMessage}</small>}{POWERED_BY.address.map(line => <small key={line}>{line}</small>)}{!store.url.includes(POWERED_BY.url) && <small>{POWERED_BY.url}</small>}</div>}
    </div>
    <figcaption>見本です（番号・品目・金額・期限は例）。QRコードは配置の見本です。ロゴは印字される白黒の点で表示しています。</figcaption>
  </figure>;
}
