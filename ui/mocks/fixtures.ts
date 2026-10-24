import type { Call, Order, Product, RegisterEvent, RegisterSession, RegisterState, Role, Staff } from "../../src/types/order";
import type { CurrentStaff } from "../../src/hooks/use-staff";
import type { PaymentRelay } from "../../src/hooks/use-payment-relay";

/** 差し替え版のフックが返すデータ。テストごとに hooksConfig で渡す。 */
export type Fixtures = {
  recommendations?: import("../../src/lib/recommendations/domain").RecommendationRule[];
  role?: Role | null;
  path?: string;
  products?: Product[]; orders?: Order[]; calls?: Call[];
  registerState?: RegisterState; session?: RegisterSession | null; events?: RegisterEvent[]; history?: RegisterSession[];
  staff?: Staff[]; currentStaff?: CurrentStaff | null;
  waitMinutes?: number | null;
  printers?: { id: string; lastSeenAt: number; waiting?: number; lastError?: string; lastErrorAt?: number }[];
  devices?: { printer?: boolean; qrReader?: boolean };
  /** 店舗の情報（settings/store）。 */
  store?: Partial<import("../../src/lib/store/domain").StoreSettings>;
  /** 購入時のクーポン発券の設定（settings/couponCampaign）。 */
  campaign?: Partial<import("../../src/lib/coupons/campaign").CouponCampaign>;
  /** 店舗ロゴ（settings/storeLogo）。 */
  storeLogo?: { width: number; height: number; data: string } | null;
  /** 権限（settings/permissions）。渡さなければ既定。 */
  permissions?: Partial<Record<import("../../src/lib/permissions/domain").PermissionKey, "manager" | "staff">>;
  /** スマホの決済待機画面へ送った Square 決済の依頼。 */
  relays?: PaymentRelay[];
  /** お客様表示が受け取る内容（customerDisplays/{表示ID}）と、この端末の表示ID。 */
  customerDisplay?: import("../../src/lib/customer-display/domain").CustomerDisplayState | null;
  customerDisplayId?: string;
  /** post() が返す値。パスごとに指定する。 */
  responses?: Record<string, unknown>;
};
let current: Fixtures = {};
let version = 0;
const listeners = new Set<() => void>();
export const setFixtures = (value: Fixtures) => { current = value; };
export const fixtures = () => current;
/** 表示中にデータを変える（リアルタイム更新の代わり）。テストからは window.__updateFixtures({ calls }) で呼ぶ。 */
export function updateFixtures(patch: Partial<Fixtures>) { current = { ...current, ...patch }; version++; listeners.forEach(listener => listener()); }
export const subscribeFixtures = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const fixturesVersion = () => version;
if (typeof window !== "undefined") (window as unknown as { __updateFixtures: typeof updateFixtures }).__updateFixtures = updateFixtures;
