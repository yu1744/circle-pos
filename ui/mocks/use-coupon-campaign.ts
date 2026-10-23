import { fixtures } from "./fixtures";
import { DEFAULT_CAMPAIGN } from "../../src/lib/coupons/campaign";
export function useCouponCampaign() { return { ...DEFAULT_CAMPAIGN, ...fixtures().campaign }; }
