import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { Kiosk } from "@/components/kiosk";
export default function Page() { return <Shell manual="kiosk" title="商品を選択してください" subtitle="セルフ注文" fill customerFacing><RoleGate role="kiosk"><Kiosk/></RoleGate></Shell>; }
