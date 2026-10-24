import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { SquareCallback } from "@/components/square-callback";
export default function Page() { return <Shell manual="cashier" title="決済結果の確認" subtitle="SQUARE PAYMENT"><RoleGate role="cashier" additionalRoles={["payment"]}><SquareCallback/></RoleGate></Shell>; }
