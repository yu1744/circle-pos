import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { ReceiptIssuer } from "@/components/receipts";
export default function Page() { return <Shell tabbed fill manual="receipts" title="領収書" subtitle="領収書の発行・再発行"><RoleGate role="cashier"><ReceiptIssuer/></RoleGate></Shell>; }
