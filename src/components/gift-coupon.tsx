"use client";
import { useState } from "react";
import { Dialog } from "./ui";
import { post } from "./session";
import { CouponCameraQrButton } from "./camera-qr";
import { couponCodeFromQr } from "@/lib/coupons/domain";
import { useQrScanner } from "@/hooks/use-qr";
import { playSound } from "@/lib/sound";
export function GiftCouponButton({ token, disabled, onDone, open, onOpenChange, qrReader }: { token: string | null; disabled: boolean; open: boolean; onOpenChange: (open: boolean) => void; qrReader: boolean; onDone: (id: string, message: string) => void }) {
  const setOpen = onOpenChange;
  const [code, setCode] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useQrScanner(setCode, open && qrReader, true);
  async function redeem() {
    if (!couponCodeFromQr(code)) return;
    setBusy(true); setError("");
    try {
      const result = await post<{ orderId: string; callNumber: string; printProblem?: string }>("/api/coupons/redeem-gift", { code: couponCodeFromQr(code), staffToken: token });
      playSound("coupon"); setOpen(false); setCode(""); onDone(result.orderId, `${result.callNumber}：無料商品券で0円のお会計を受け付けました。${result.printProblem || ""}`);
    } catch (cause) { playSound("error"); setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <><button type="button" className="secondary" disabled={disabled || !token} onClick={() => setOpen(true)}>無料商品券だけで0円会計</button><Dialog open={open} title="無料商品券で0円会計" onClose={() => { if (!busy) setOpen(false); }}>
    <p>番号札を選ばずに無料商品券を読み込むと、無料商品1点の注文として受け付けます。調理・お渡しは通常の注文と同じです。</p>
    <label>無料商品券のコード<input value={code} onChange={e => setCode(e.target.value)} disabled={busy} autoComplete="off"/></label><CouponCameraQrButton onRead={setCode} disabled={busy}/>
    {error && <p role="alert" className="alert">{error}</p>}<button disabled={busy || !couponCodeFromQr(code)} onClick={redeem}>{busy ? "確認しています…" : "無料商品1点で0円会計する"}</button>
  </Dialog></>;
}
