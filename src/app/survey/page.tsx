import { Shell } from "@/components/ui";
import { SurveyForm } from "@/components/survey";
export default async function Page({ searchParams }: { searchParams: Promise<{ ticket?: string }> }) {
  const { ticket } = await searchParams;
  return <Shell title="ご利用アンケート" subtitle="ご協力をお願いします" customerFacing><section className="survey-page"><SurveyForm ticket={ticket}/></section></Shell>;
}
