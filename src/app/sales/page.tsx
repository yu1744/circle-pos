import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { SalesManager } from "@/components/sales-manager";
export default function Page() { return <Shell tabbed manual="sales" title="売上管理" subtitle="日別・商品別の売上"><RoleGate role="cashier"><SalesManager/></RoleGate></Shell>; }
