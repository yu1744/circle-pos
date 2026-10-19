import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { AuditLog } from "@/components/audit-log";
export default function Page() { return <Shell tabbed fill manual="audit" title="操作ログ" subtitle="重要な操作の記録"><RoleGate role="cashier"><AuditLog/></RoleGate></Shell>; }
