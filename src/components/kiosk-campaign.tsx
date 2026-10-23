"use client";
import { Gift } from "lucide-react";
import { useCouponCampaign } from "@/hooks/use-coupon-campaign";
import { campaignProductBadge } from "@/lib/coupons/campaign";

/** セルフ注文の商品カードに出す、購入時のクーポン発券の案内（その商品が対象で、発券できるときだけ）。 */
export function CampaignBadge({ productId }: { productId: string }) {
  const campaign = useCouponCampaign();
  const text = campaignProductBadge(campaign, productId);
  return text ? <span className="campaign-badge"><Gift size={14}/>{text}</span> : null;
}

/** 注文完了の画面で、クーポンを受け取り忘れないように知らせる。 */
export function CampaignCouponNotice({ label }: { label: string }) {
  return <p className="campaign-notice" role="status"><Gift size={22}/><span><b>{label}のクーポンが出ます。</b>番号札と一緒にお受け取りください。</span></p>;
}
