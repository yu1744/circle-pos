import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { RegisterManager } from "@/components/register";
export default function Page() { return <Shell tabbed fill manual="register" title="レジ点検・精算" subtitle="レジ開け・入出金・点検・精算"><RoleGate role="cashier"><RegisterManager/></RoleGate></Shell>; }
