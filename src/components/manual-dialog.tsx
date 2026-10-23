"use client";
import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import { Info, X } from "lucide-react";
import { MANUALS, MANUAL_ORDER, manualImage, type Manual, type ManualKey } from "@/lib/manual";
import { CASHIER_GROUPS, screensOf } from "@/lib/screens";
import styles from "./manual-dialog.module.css";

/** 使い方を開く場所（画面と、その中の節）。節を渡すと、その節まで送って目立たせる。 */
export type ManualTarget = { key: ManualKey; section?: string };
const ManualContext = createContext<((target: ManualTarget) => void) | null>(null);
/** 画面の中から使い方を開く（Shell の中だけで使える）。 */
export const ManualProvider = ManualContext.Provider;

const sectionId = (key: ManualKey, index: number) => `manual-${key}-${index}`;
/** 左の目次：全体の流れ → 受付・会計アカウントのまとまりごと → ほかの端末（端末メニューと同じ並び）。 */
const TOC: { label: string; keys: ManualKey[] }[] = (() => {
  const keyOf = (href: string) => href.slice(1).replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
  const known = (key: string): key is ManualKey => key in MANUALS;
  const groups = CASHIER_GROUPS.map(g => ({ label: g.label, keys: screensOf(g.key).map(s => keyOf(s.href)).filter(known) }));
  const listed = new Set(["overview", ...groups.flatMap(g => g.keys)]);
  return [{ label: "全体", keys: ["overview" as ManualKey] }, ...groups, { label: "ほかの端末", keys: MANUAL_ORDER.filter(key => !listed.has(key)) }];
})();

/** 手順と画面の画像。節ごとに左に手順、右に画像（画像のない節は手順だけ）。 */
export function ManualContent({ manual, manualKey, headingLevel = 3, highlight }: { manual: Manual; manualKey: ManualKey; headingLevel?: 2 | 3; highlight?: number }) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return <div className="manual-content">
    <p className="manual-account">使用アカウント：{manual.account}</p>
    {manual.sections.map((section, index) => { const image = manualImage(manualKey, section.heading); return <section key={section.heading} id={sectionId(manualKey, index)} className={`${image ? "with-image" : ""} ${highlight === index ? styles.highlight : ""}`}>
      <Heading>{section.heading}</Heading>
      <div className="manual-section-body">
        <ol>{section.steps.map(step => <li key={step}>{step}</li>)}</ol>
        {/* 画像を作っていないときは出さない。 */}
        {image && <img src={image} alt={`${manual.title}：${section.heading}の画面`} loading="lazy" onError={event => { event.currentTarget.hidden = true; }}/>}
      </div>
    </section>; })}
  </div>;
}

/**
 * 使い方（操作中の画面の上に重ねて読む。閉じるとそのまま操作に戻れる）。別のページへは移らず、ほかの画面の使い方も左の目次で切り替えて読む。
 * 画面の画像を大きく見せるため、画面いっぱい近くまで広げる。
 */
export function ManualDialog({ target, onClose }: { target: ManualTarget | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [key, setKey] = useState<ManualKey>(target?.key ?? "overview");
  const [highlight, setHighlight] = useState<number | undefined>();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (target && !dialog.open) dialog.showModal();
    if (!target && dialog.open) dialog.close();
    if (!target) return;
    // 開くたびに、開いた場所（今の画面、または ⓘ を押した節）から始める。
    const index = target.section ? MANUALS[target.key].sections.findIndex(s => s.heading === target.section) : -1;
    setKey(target.key); setHighlight(index >= 0 ? index : undefined);
    requestAnimationFrame(() => {
      const section = index >= 0 ? document.getElementById(sectionId(target.key, index)) : null;
      if (section) section.scrollIntoView({ block: "start" }); else scroll.current?.scrollTo({ top: 0 });
    });
  }, [target]);
  const manual = MANUALS[key];
  const show = (next: ManualKey) => { setKey(next); setHighlight(undefined); scroll.current?.scrollTo({ top: 0 }); };
  return <dialog className={`modal manual-modal ${styles.dialog}`} ref={ref} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === ref.current) onClose(); }}>
    <div className={`modal-body ${styles.body}`}>
      <div className="manual-modal-head"><h2 id={titleId}>使い方：{manual.title}</h2><button type="button" className="text-button" aria-label="閉じる" onClick={onClose}><X size={22}/></button></div>
      <div className={styles.layout}>
        <nav className={styles.toc} aria-label="ほかの画面の使い方">
          {TOC.map(group => <div key={group.label} className={styles.tocGroup}>
            <span>{group.label}</span>
            {group.keys.map(k => <button type="button" key={k} className={k === key ? styles.current : ""} aria-pressed={k === key} onClick={() => show(k)}>{MANUALS[k].title}</button>)}
          </div>)}
        </nav>
        <div className={`manual-scroll ${styles.scroll}`} ref={scroll}><ManualContent manual={manual} manualKey={key} highlight={highlight}/></div>
      </div>
      <div className="manual-modal-foot"><button type="button" onClick={onClose}>閉じる</button></div>
    </div>
  </dialog>;
}

/**
 * 画面の中に置く ⓘ。押すと、その操作の使い方（画像つき）を、該当する節から開く。Shell の外（使い方のない画面）では出さない。
 */
export function InfoButton({ manual, section, label }: { manual: ManualKey; section?: string; label?: string }) {
  const open = useContext(ManualContext);
  if (!open) return null;
  return <button type="button" className={styles.info} aria-label={`使い方：${label ?? section ?? MANUALS[manual].title}`} title="使い方を見る"
    onClick={() => open({ key: manual, section })}><Info size={18} aria-hidden="true"/></button>;
}

