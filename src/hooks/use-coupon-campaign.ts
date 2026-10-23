"use client";
import { useSyncExternalStore } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";
import { DEFAULT_CAMPAIGN, campaignOf, type CouponCampaign } from "@/lib/coupons/campaign";

/**
 * 購入時のクーポン発券の設定（settings/couponCampaign）。セルフ注文の商品カードごとに使うので、
 * 購読は画面で1つだけにして、使っている部品が1つもなくなったら止める。読めない（権限がない・未設定）ときは発券しない設定として扱う。
 */
let value: CouponCampaign = DEFAULT_CAMPAIGN;
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  stop ??= onSnapshot(doc(firebaseClient().db, "settings", "couponCampaign"),
    snapshot => { value = campaignOf(snapshot.data()); listeners.forEach(l => l()); },
    () => { value = DEFAULT_CAMPAIGN; listeners.forEach(l => l()); });
  return () => { listeners.delete(listener); if (!listeners.size) { stop?.(); stop = null; } };
}
export function useCouponCampaign() {
  return useSyncExternalStore(subscribe, () => value, () => DEFAULT_CAMPAIGN);
}
