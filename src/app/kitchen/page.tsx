import type { Metadata } from "next";
import { manifestUrl } from "@/lib/pwa";
import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { Kitchen } from "@/components/kitchen";
/** ホーム画面に追加すると、この画面が直接開くアプリになる（PWA）。 */
export const metadata: Metadata = { manifest: manifestUrl("kitchen"), appleWebApp: { capable: true, title: "調理管理", statusBarStyle: "black" } };
export default function Page() { return <Shell manual="kitchen" title="調理管理" subtitle="注文順に表示" fill><RoleGate role="kitchen"><Kitchen/></RoleGate></Shell>; }
