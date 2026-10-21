import { Shell, ManualContent } from "@/components/ui";
import { MANUALS, MANUAL_ORDER } from "@/lib/manual";
export default function Page() {
  return <Shell title="操作マニュアル" subtitle="画面ごとの使い方">
    <nav className="manual-toc" aria-label="目次">{MANUAL_ORDER.map(key => <a key={key} href={`#${key}`}>{MANUALS[key].title}</a>)}</nav>
    {MANUAL_ORDER.map(key => <section className="management-panel manual-page-section" id={key} key={key}><h2>{MANUALS[key].title}</h2><ManualContent manual={MANUALS[key]} manualKey={key}/></section>)}
  </Shell>;
}
