import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { Kitchen } from "@/components/kitchen";
export default function Page() { return <Shell manual="kitchen" title="調理管理" subtitle="注文順に表示" fill><RoleGate role="kitchen"><Kitchen/></RoleGate></Shell>; }
