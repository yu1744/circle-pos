import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { Cashier } from "@/components/cashier";
export default function Page() { return <Shell tabbed manual="cashier" title="受付・会計" subtitle="商品受取時のお会計" fill><RoleGate role="cashier"><Cashier/></RoleGate></Shell>; }
