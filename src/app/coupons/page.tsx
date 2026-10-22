import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { CouponManager } from "@/components/coupons";
export default function Page() { return <Shell tabbed fill manual="coupons" title="クーポン" subtitle="クーポンの発行・使用状況"><RoleGate role="cashier"><CouponManager/></RoleGate></Shell>; }
