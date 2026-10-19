import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { StaffManager } from "@/components/staff";
export default function Page() { return <Shell tabbed fill manual="staff" title="担当者管理" subtitle="担当者の登録・無効化"><RoleGate role="cashier"><StaffManager/></RoleGate></Shell>; }
