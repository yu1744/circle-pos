import { RoleGate } from "@/components/session";
import { Shell } from "@/components/ui";
import { SurveyManager } from "@/components/survey-manager";
export default function Page() { return <Shell tabbed manual="overview" title="アンケート" subtitle="お客様からの回答"><RoleGate role="cashier"><SurveyManager/></RoleGate></Shell>; }
