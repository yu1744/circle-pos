"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownRight, Volume2, VolumeX } from "lucide-react";
import { useLive } from "@/hooks/use-live";
import { useSpeech } from "@/hooks/use-speech";
import { callAnnouncement } from "@/lib/calls/speech";
import { LiveStatus } from "./ui";
import type { Call } from "@/types/order";

const PAGE_INTERVAL = 8_000;
// 点滅そのものはCSSが8回で止まる。この時間は強調の状態を片付けるためのもの。
const HIGHLIGHT_INTERVAL = 12_000;
const CARD_GAP = 12;
// 調理中は件数を見せたいので小さく詰め、お呼び出し中は遠くから読めるように大きく取る。
const SECTION = {
  waiting: { width: 200, height: 132, maxColumns: 5, maxRows: 5 },
  ready: { width: 280, height: 200, maxColumns: 4, maxRows: 4 },
} as const;

export function PickupMonitor() {
  const live = useLive("calls");
  const speech = useSpeech();
  const known = useRef<Set<string> | null>(null);
  const timers = useRef<number[]>([]);
  const [announced, setAnnounced] = useState("");
  const [highlighted, setHighlighted] = useState<string[]>([]);
  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);
  const waiting = useMemo(() => live.data.filter(call => call.status !== "ready"), [live.data]);
  const ready = useMemo(() => live.data.filter(call => call.status === "ready").sort((a, b) => (a.readyAt ?? 0) - (b.readyAt ?? 0)), [live.data]);
  // 読み上げと点滅は「調理中からお呼び出しへ移った番号」だけ。新規注文では鳴らさない。
  useEffect(() => {
    if (live.loading || live.error) return;
    const previous = known.current;
    known.current = new Set(ready.map(call => call.id));
    if (!previous) return; // 起動時に並んでいる番号は読み上げない。
    const added = ready.filter(call => !previous.has(call.id));
    if (!added.length) return;
    setAnnounced(added.map(call => call.callNumber).join("、"));
    for (const call of added) speech.speak(callAnnouncement(call.callNumber));
    const ids = added.map(call => call.id);
    setHighlighted(current => [...current, ...ids]);
    const timer = window.setTimeout(() => {
      setHighlighted(current => current.filter(id => !ids.includes(id)));
      timers.current = timers.current.filter(pending => pending !== timer);
    }, HIGHLIGHT_INTERVAL);
    timers.current.push(timer);
  }, [ready, live.loading, live.error, speech]);
  return <>
    <div className="monitor-toolbar">
      <p className="monitor-description">番号をお確かめのうえ、<strong>受付でお会計・お受け取り</strong>をお願いします。</p>
      <div className="monitor-controls">
        {speech.supported && <button type="button" className="speech-toggle" aria-pressed={speech.enabled} onClick={speech.toggle}>{speech.enabled ? <Volume2 size={18}/> : <VolumeX size={18}/>}<span>音声案内 {speech.enabled ? "オン" : "オフ"}</span></button>}
      </div>
    </div>
    <LiveStatus {...live}/>
    <div className="call-split">
      <CallSection tone="waiting" title="ただいま調理中" note="できあがり次第お呼び出しします" blank="ただいま調理待ちの番号はありません。" calls={waiting}/>
      <CallSection tone="ready" title="お呼び出し中" note="お受け取りください" blank="できあがりましたら、こちらに番号を表示します。" calls={ready} highlighted={highlighted}/>
    </div>
    <p className="visually-hidden" role="status">{announced && `お呼出番号 ${announced} のお客様、窓口までお越しください。`}</p>
    <div className="monitor-bottom"><span>お会計は受付で</span><strong>現金 / Square決済</strong><span>ご用意してお待ちください</span></div>
  </>;
}

function CallSection({ tone, title, note, blank, calls, highlighted = [] }: { tone: "waiting" | "ready"; title: string; note: string; blank: string; calls: Call[]; highlighted?: string[] }) {
  const area = useRef<HTMLDivElement>(null);
  const known = useRef<Set<string> | null>(null);
  const [fit, setFit] = useState({ columns: 2, rows: 2 });
  const [page, setPage] = useState(0);
  // 触れない画面なのでスクロールさせない。枠に収まる枚数を測り、あふれた分はページ送りで見せる。
  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const { width, height, maxColumns, maxRows } = SECTION[tone];
    const fits = (available: number, card: number) => Math.floor((available + CARD_GAP) / (card + CARD_GAP));
    const measure = () => setFit(previous => {
      const columns = Math.max(1, Math.min(maxColumns, fits(element.clientWidth, width)));
      const rows = Math.max(1, Math.min(maxRows, fits(element.clientHeight, height)));
      return previous.columns === columns && previous.rows === rows ? previous : { columns, rows };
    });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [tone]);
  const capacity = fit.columns * fit.rows;
  const pageCount = Math.max(1, Math.ceil(calls.length / capacity));
  // 1ページに収まるうちは、番号が大きく見えるように必要な数だけの枠にする。
  const columns = pageCount > 1 ? fit.columns : Math.max(1, Math.min(fit.columns, calls.length));
  const rows = pageCount > 1 ? fit.rows : Math.max(1, Math.ceil(Math.max(1, calls.length) / columns));
  const current = Math.min(page, pageCount - 1);
  const visible = calls.slice(current * capacity, current * capacity + capacity);
  useEffect(() => {
    if (pageCount < 2) { setPage(0); return; }
    const timer = setInterval(() => setPage(value => (value + 1) % pageCount), PAGE_INTERVAL);
    return () => clearInterval(timer);
  }, [pageCount]);
  // 増えた番号が必ず画面に出ているよう、その番号のあるページへ移す。
  useEffect(() => {
    const previous = known.current;
    known.current = new Set(calls.map(call => call.id));
    if (!previous) return;
    const index = calls.findIndex(call => !previous.has(call.id));
    if (index >= 0) setPage(Math.floor(index / capacity));
  }, [calls, capacity]);
  return <section className={`call-section ${tone}`}>
    <header className="call-section-head">
      <h2>{title}<span className="call-count">{calls.length}</span></h2>
      {pageCount > 1 ? <span className="monitor-paging">{current + 1} / {pageCount} ページ<small>自動で切り替わります</small></span> : <span className="call-section-note">{note}</span>}
    </header>
    <div className="call-area" ref={area}>
      {calls.length
        ? <div className="call-grid" aria-label={title} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
          {visible.map(call => <div className={`call-card ${tone}${highlighted.includes(call.id) ? " is-new" : ""}`} key={call.id}>
            {tone === "ready" && <span>お呼出番号</span>}
            <strong>{call.callNumber}</strong>
            {tone === "ready" && <span className="call-ready">お受け取りください <ArrowDownRight size={20}/></span>}
          </div>)}
        </div>
        : <p className="call-blank">{blank}</p>}
    </div>
  </section>;
}
