import type { Metadata, Viewport } from "next";
import { manifestUrl } from "@/lib/pwa";
import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { Kiosk } from "@/components/kiosk";
/** ホーム画面に追加すると、この画面が直接開くアプリになる（PWA）。 */
export const metadata: Metadata = { manifest: manifestUrl("kiosk"), appleWebApp: { capable: true, title: "セルフ注文", statusBarStyle: "black" } };
/** お客様が触る画面なので、ピンチやダブルタップで画面が拡大されないようにする。 */
export const viewport: Viewport = { maximumScale: 1, userScalable: false };
export default function Page() { return <Shell manual="kiosk" title="商品を選択してください" subtitle="セルフ注文" fill customerFacing><RoleGate role="kiosk"><Kiosk/></RoleGate></Shell>; }
