"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { useLive } from "@/hooks/use-live";
import { playSound, unlockSound } from "@/lib/sound";
import { LiveStatus } from "./ui";
import { StaffExit } from "./staff-exit";
import { EnvironmentBadge } from "./environment-badge";
import { useReportCustomerAlert } from "@/hooks/use-customer-alert";
import { useOnline } from "@/hooks/use-live";
import type { Call } from "@/types/order";

const PAGE_INTERVAL = 8_000;
// 点滅（カードと画面の外周）はCSSが1.2秒×8回（9.6秒）で止まる。この時間は強調の状態を片付けるためのもので、
// 強調している間はその番号のページから切り替えない（点滅の途中で番号が画面から消えないように）。
const HIGHLIGHT_INTERVAL = 12_000;
const CARD_GAP = 12;
// 左右でカードと番号の大きさを揃える。
// width・height はカードの最小の大きさ（何枚並べるかの目安）で、その比率（横:縦）はどの大きさでも保つ（件数でカードの形を変えない）。
const SECTION = {
  waiting: { width: 240, height: 170, maxColumns: 3, maxRows: 4 },
  ready: { width: 240, height: 170, maxColumns: 3, maxRows: 4 },
} as const;

export function PickupMonitor() {
  const live = useLive("calls");
  const online = useOnline();
  useReportCustomerAlert("monitor", !online ? "ネットワーク接続が切れています。" : live.error);
  // 読み上げは周りの騒がしさで聞き取れないので、チャイムで注意を引くだけにする。
  // ブラウザは操作なしで音を出させないので、開店前にスタッフが「お知らせ音」を1回押す（押した瞬間に鳴らして確かめられる）。
  const [sound, setSound] = useState(false);
  const toggleSound = () => {
    if (sound) { setSound(false); return; }
    unlockSound(); setSound(true);
    window.setTimeout(() => playSound("chime"), 80);
  };
  const known = useRef<Set<string> | null>(null);
  const timers = useRef<number[]>([]);
  const [announced, setAnnounced] = useState("");
  const [highlighted, setHighlighted] = useState<string[]>([]);
  // 画面の外周の点滅。番号が出るたびに数え直し、点滅を最初からやり直す。
  const [alerts, setAlerts] = useState(0);
  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);
  const waiting = useMemo(() => live.data.filter(call => call.status !== "ready"), [live.data]);
  const ready = useMemo(() => live.data.filter(call => call.status === "ready").sort((a, b) => (a.readyAt ?? 0) - (b.readyAt ?? 0)), [live.data]);
  const knownOrders = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (live.loading || live.error) return;
    const previous = knownOrders.current;
    knownOrders.current = new Set(live.data.map(call => call.id));
    if (previous && sound && live.data.some(call => call.status !== "ready" && !previous.has(call.id))) playSound("scan");
  }, [live.data, live.loading, live.error, sound]);
  // チャイムと点滅は「調理中からお呼び出しへ移った番号」だけ。新規注文では鳴らさない。
  useEffect(() => {
    if (live.loading || live.error) return;
    const previous = known.current;
    known.current = new Set(ready.map(call => call.id));
    if (!previous) return; // 起動時に並んでいる番号では鳴らさない。
    const added = ready.filter(call => !previous.has(call.id));
    if (!added.length) return;
    setAnnounced(added.map(call => call.callNumber).join("、"));
    // 何件出ても、チャイムは1回だけ鳴らす。
    if (sound) playSound("chime");
    const ids = added.map(call => call.id);
    setHighlighted(current => [...current, ...ids]);
    setAlerts(value => value + 1);
    const timer = window.setTimeout(() => {
      setHighlighted(current => current.filter(id => !ids.includes(id)));
      timers.current = timers.current.filter(pending => pending !== timer);
    }, HIGHLIGHT_INTERVAL);
    timers.current.push(timer);
  }, [ready, live.loading, live.error, sound]);
  return <>
    <div className="monitor-toolbar">
      <EnvironmentBadge/>
      <div className="monitor-controls">
        <button type="button" className="speech-toggle" aria-pressed={sound} onClick={toggleSound}>{sound ? <Volume2 size={18}/> : <VolumeX size={18}/>}<span>お知らせ音 {sound ? "オン" : "オフ"}</span></button>
        <StaffExit/>
      </div>
    </div>
    <LiveStatus {...live} loadingMessage="呼出番号を読み込んでいます…"/>
    <div className="call-split">
      <CallSection tone="waiting" title="ただいま調理中" note="できあがり次第お呼び出しします" blank="ただいま調理待ちの番号はありません。" calls={waiting}/>
      <CallSection tone="ready" title="お呼び出し中" note="お受け取りください" blank="できあがりましたら、こちらに番号を表示します。" calls={ready} highlighted={highlighted}/>
    </div>
    {/* カードの反転だけでは気づきにくいので、新しい番号が出ている間は画面の外周も黄色で点滅させる。 */}
    {highlighted.length > 0 && <div className="monitor-alert" key={alerts} aria-hidden="true"/>}
    <p className="visually-hidden" role="status">{announced && `お呼出番号 ${announced} のお客様、窓口までお越しください。`}</p>
  </>;
}

function CallSection({ tone, title, note, blank, calls, highlighted = [] }: { tone: "waiting" | "ready"; title: string; note: string; blank: string; calls: Call[]; highlighted?: string[] }) {
  const area = useRef<HTMLDivElement>(null);
  const known = useRef<Set<string> | null>(null);
  const [fit, setFit] = useState({ columns: 2, rows: 2, width: 0, height: 0 });
  const [page, setPage] = useState(0);
  const [outgoing, setOutgoing] = useState<Call[] | null>(null);
  // 触れない画面なのでスクロールさせない。枠に収まる枚数を測り、あふれた分はページ送りで見せる。
  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const { width, height, maxColumns, maxRows } = SECTION[tone];
    const fits = (available: number, card: number) => Math.floor((available + CARD_GAP) / (card + CARD_GAP));
    const measure = () => setFit(previous => {
      const columns = Math.max(1, Math.min(maxColumns, fits(element.clientWidth, width)));
      const rows = Math.max(1, Math.min(maxRows, fits(element.clientHeight, height)));
      const next = { columns, rows, width: element.clientWidth, height: element.clientHeight };
      return (Object.keys(next) as (keyof typeof next)[]).every(key => previous[key] === next[key]) ? previous : next;
    });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [tone]);
  const capacity = fit.columns * fit.rows;
  const pageCount = Math.max(1, Math.ceil(calls.length / capacity));
  // 件数が少ない側だけ拡大せず、左右とも枠に収まる列・行数を使う。
  const columns = fit.columns;
  const rows = fit.rows;
  const card = cardSize(SECTION[tone], fit, columns, rows);
  // 新しい番号を強調している間は、その番号のあるページに留める（強調が終わってから、また自動で切り替える）。
  // ページは覚えておかず、表示するたびに番号の位置から計算する（枠を測り直して1ページの枚数が変わっても、その番号を出し続ける）。
  const focused = [...highlighted].reverse().map(id => calls.findIndex(call => call.id === id)).find(index => index >= 0) ?? -1;
  const holding = focused >= 0;
  const current = holding ? Math.floor(focused / capacity) : Math.min(page, pageCount - 1);
  const visible = calls.slice(current * capacity, current * capacity + capacity);
  useEffect(() => {
    if (pageCount < 2) { setPage(0); return; }
    if (holding) { setPage(current); return; }
    const timer = setInterval(() => {
      setOutgoing(calls.slice(current * capacity, current * capacity + capacity));
      setPage(value => (value + 1) % pageCount);
    }, PAGE_INTERVAL);
    return () => clearInterval(timer);
  }, [pageCount, holding, current, calls, capacity]);
  // 新着の優先表示と画面サイズ変更では最新の配置を優先する。
  // 同じ番号一覧の再取得だけでは、進行中のスクロールを中断しない。
  useEffect(() => setOutgoing(null), [capacity, fit.width, fit.height, holding]);
  // 増えた番号が必ず画面に出ているよう、その番号のあるページへ移す。
  useEffect(() => {
    const previous = known.current;
    known.current = new Set(calls.map(call => call.id));
    if (!previous) return;
    const index = calls.findIndex(call => !previous.has(call.id));
    if (index >= 0) { setOutgoing(null); setPage(Math.floor(index / capacity)); }
  }, [calls, capacity]);
  const scrolling = !!outgoing && !holding && pageCount > 1;
  const gridStyle = card ? { gridTemplateColumns: `repeat(${columns}, ${card.width}px)`, gridAutoRows: `${card.height}px` } : { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` };
  return <section className={`call-section ${tone}`}>
    <header className="call-section-head">
      <h2>{title}<span className="call-count">{calls.length}</span></h2>
      <span className="call-section-note">{note}</span>
    </header>
    <div className={`monitor-page-banner${pageCount > 1 ? " has-pages" : ""}`}>
      {pageCount > 1 ? <>
        <span className="monitor-paging"><strong>{current + 1} / {pageCount} <span>ページ</span></strong><small>{holding ? "新しい番号を表示中" : "自動で切り替わります"}</small></span>
      </> : <p className="monitor-page-guidance">{calls.length ? "すべての番号を表示しています" : "番号が入り次第、表示します"}</p>}
    </div>
    <div className="call-area" ref={area}>
      {calls.length
        ? <div key={current} className={`call-grid${scrolling ? " call-page-incoming" : ""}`} aria-label={title} style={gridStyle} onAnimationEnd={event => {
          if (event.target === event.currentTarget && event.animationName === "call-page-in") setOutgoing(null);
        }}>
          {visible.map(call => <div className={`call-card ${tone}${highlighted.includes(call.id) ? " is-new" : ""}`} key={call.id}>
            {/* 番号を大きく見せるため、カードの中は番号だけにする（「お受け取りください」は見出しにある）。 */}
            <strong>{call.callNumber}</strong>
          </div>)}
        </div>
        : <p className="call-blank">{blank}</p>}
      {scrolling && <div className="call-grid call-page-outgoing" aria-hidden="true" style={gridStyle}>
        {outgoing.filter(call => calls.some(currentCall => currentCall.id === call.id)).map(call => <div className={`call-card ${tone}`} key={call.id}><strong>{call.callNumber}</strong></div>)}
      </div>}
    </div>
  </section>;
}

/**
 * カードの大きさ。枠（width × height）に columns × rows 枚が収まる最大の大きさで、横:縦の比率は SECTION の値に保つ。
 * まだ枠を測っていないときは null（そのときは枠いっぱいに並べる）。
 */
export function cardSize(section: { width: number; height: number }, area: { width: number; height: number }, columns: number, rows: number) {
  if (area.width <= 0 || area.height <= 0) return null;
  const ratio = section.width / section.height;
  const byWidth = (area.width - CARD_GAP * (columns - 1)) / columns, byHeight = (area.height - CARD_GAP * (rows - 1)) / rows;
  const width = Math.max(1, Math.floor(Math.min(byWidth, byHeight * ratio)));
  return { width, height: Math.max(1, Math.floor(width / ratio)) };
}
