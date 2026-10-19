import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { MenuManager } from "@/components/menu-manager";
export default function Page() { return <Shell tabbed fill manual="menu" title="メニュー管理" subtitle="商品・価格・販売状態"><RoleGate role="cashier"><MenuManager/></RoleGate></Shell>; }
