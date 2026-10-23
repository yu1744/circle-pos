import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { PermissionsManager } from "@/components/permissions";
export default function Page() { return <Shell tabbed fill manual="permissions" title="権限" subtitle="責任者だけの操作の切り替え"><RoleGate role="cashier"><PermissionsManager/></RoleGate></Shell>; }
