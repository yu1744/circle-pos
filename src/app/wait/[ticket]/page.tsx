import { Shell } from "@/components/ui";
import { WaitStatusView } from "@/components/wait-status";
/** 番号札の QR から開く、お客様向けの待ち状況。ログイン不要。 */
export default async function Page({ params }: { params: Promise<{ ticket: string }> }) {
  const { ticket } = await params;
  return <Shell title="待ち状況" subtitle="番号札の QR から" customerFacing><WaitStatusView ticket={ticket}/></Shell>;
}
