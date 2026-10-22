import type { Metadata } from "next";
import { manifestUrl } from "@/lib/pwa";
import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { PickupMonitor } from "@/components/monitor";
/** ホーム画面に追加すると、この画面が直接開くアプリになる（PWA）。 */
export const metadata: Metadata = { manifest: manifestUrl("monitor"), appleWebApp: { capable: true, title: "呼出表示", statusBarStyle: "black" } };
export default function Page() { return <Shell manual="monitor" title="お受け取り番号" subtitle="受付へお越しください" monitor fill><RoleGate role="monitor"><PickupMonitor/></RoleGate></Shell>; }
