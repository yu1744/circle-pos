import type { Metadata } from "next";
import { manifestUrl } from "@/lib/pwa";
import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { PaymentTerminal } from "@/components/payment-terminal";
/** ホーム画面に追加すると、この画面が直接開くアプリになる（PWA）。 */
export const metadata: Metadata = { manifest: manifestUrl("pay"), appleWebApp: { capable: true, title: "決済待機", statusBarStyle: "black" } };
export default function Page() { return <Shell manual="cashier" title="決済待機" subtitle="PCから送られたSquare決済" fill><RoleGate role="payment"><PaymentTerminal/></RoleGate></Shell>; }
