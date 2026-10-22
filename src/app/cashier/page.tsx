import type { Metadata } from "next";
import { manifestUrl } from "@/lib/pwa";
import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { Cashier } from "@/components/cashier";
/** ホーム画面に追加すると、この画面が直接開くアプリになる（PWA）。 */
export const metadata: Metadata = { manifest: manifestUrl("cashier"), appleWebApp: { capable: true, title: "受付・会計", statusBarStyle: "black" } };
export default function Page() { return <Shell tabbed manual="cashier" title="受付・会計" subtitle="商品受取時のお会計" fill><RoleGate role="cashier"><Cashier/></RoleGate></Shell>; }
