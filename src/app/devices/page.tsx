import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { DeviceSettingsManager } from "@/components/devices";
export default function Page() { return <Shell tabbed fill manual="devices" title="機器設定" subtitle="レシートプリンタ・QRリーダー"><RoleGate role="cashier"><DeviceSettingsManager/></RoleGate></Shell>; }
