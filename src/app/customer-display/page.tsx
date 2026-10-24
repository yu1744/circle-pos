import type { Metadata } from "next";
import { manifestUrl } from "@/lib/pwa";
import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { CustomerDisplay } from "@/components/customer-display";
/** ホーム画面に追加すると、この画面が直接開くアプリになる（PWA）。 */
export const metadata: Metadata = { manifest: manifestUrl("customer-display"), appleWebApp: { capable: true, title: "お客様表示", statusBarStyle: "black" } };
// お客様に見える画面なので、呼出表示と同じく見出し・端末メニュー・使い方を出さず、右上は「従業員」だけにする。
export default function Page() { return <Shell manual="customerDisplay" title="お会計" subtitle="お客様表示" monitor fill><RoleGate role="customerDisplay"><CustomerDisplay/></RoleGate></Shell>; }
