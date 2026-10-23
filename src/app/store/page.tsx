import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { StoreManager } from "@/components/store-manager";
export default function Page() { return <Shell tabbed fill manual="store" title="店舗情報" subtitle="レシートに印字する店舗の情報とロゴ"><RoleGate role="cashier"><StoreManager/></RoleGate></Shell>; }
