import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { PickupMonitor } from "@/components/monitor";
export default function Page() { return <Shell manual="monitor" title="お受け取り番号" subtitle="受付へお越しください" monitor fill><RoleGate role="monitor"><PickupMonitor/></RoleGate></Shell>; }
