"use client";
import { useEffect, useRef, useState } from "react";
import { usePermissions } from "@/hooks/use-permissions";
import { useOnline } from "@/hooks/use-live";
import { usePaging } from "@/hooks/use-paging";
import { AUDIT_ACTIONS, AUDIT_GROUPS, type AuditEntry } from "@/lib/audit/domain";
import { businessDate } from "@/lib/orders/domain";
import { downloadCsv, toCsv } from "@/lib/csv";
import { post } from "./session";
import { ConfirmDialog } from "./ui";
import { CashierNav } from "./section-nav";
import { Pager } from "./pager";
import { Toast } from "./toast";

const ROW_HEIGHT = 60;
const time = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(at);
const DETAIL_LABELS: Record<string, string> = {
  amount: "金額", reason: "理由", subtotal: "小計", discount: "割引", total: "合計", count: "回数", reissue: "再発行", openingFloat: "釣銭準備金",
  counted: "実現金残高", expected: "理論在高", difference: "過不足", carryOver: "繰越準備金", deposit: "銀行預入金", transactionId: "Square取引ID",
  coupon: "クーポン", sheets: "枚数", minSubtotal: "最低購入金額", validUntil: "有効期限", note: "メモ",
  squareSales: "Square売上", squareReported: "Square売上（アプリ）", squareDifference: "Square差額",
  code: "ID", manager: "責任者", name: "名前", active: "有効", failures: "失敗回数", pinChanged: "初回のパス変更", created: "新規登録",
  price: "価格", stock: "残数", isAvailable: "販売中", isHidden: "販売停止", taxRate: "税率", category: "カテゴリ", sortOrder: "表示順", imageUrl: "画像URL", salePrice: "セール価格",
  contentType: "画像の形式", bytes: "画像の大きさ（バイト）", removed: "外した",
};
/** 金額の項目は円で、過不足は符号付きで見せる。 */
const MONEY = new Set(["amount", "subtotal", "discount", "total", "openingFloat", "counted", "expected", "carryOver", "deposit", "squareSales", "squareReported", "minSubtotal"]);
const yen = (n: number) => new Intl.NumberFormat("ja-JP", { style: "currency", currency: "JPY" }).format(n);
function format(key: string, value: string | number | boolean | null) {
  if (value === true) return "はい";
  if (value === false) return "いいえ";
  if (typeof value === "number" && MONEY.has(key)) return yen(value);
  if (typeof value === "number" && (key === "difference" || key === "squareDifference")) return value === 0 ? yen(0) : `${value > 0 ? "+" : "−"}${yen(Math.abs(value))}`;
  return String(value ?? "");
}
const describe = (entry: AuditEntry) => Object.entries(entry.details ?? {}).map(([key, value]) => `${DETAIL_LABELS[key] ?? key}：${format(key, value)}`).join("　");

/** 操作ログ。既定では責任者だけが見られる（権限タブで切り替えられる。サーバーで確認する）。 */
export function AuditLog() {
  const { staff, can, managerOnly } = usePermissions();
  const online = useOnline();
  const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [group, setGroup] = useState("");
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [detail, setDetail] = useState<AuditEntry | null>(null);
  const guard = useRef(false);
  useEffect(() => { const today = businessDate(new Date()); setFrom(today); setTo(today); }, []);
  const shown = (entries ?? []).filter(e => !group || e.action.startsWith(group));
  const paging = usePaging(shown, { itemHeight: ROW_HEIGHT }, `${group}:${entries?.length ?? 0}`);
  async function load() {
    if (guard.current || !staff) return;
    guard.current = true; setBusy(true); setError("");
    try { setEntries((await post<{ entries: AuditEntry[] }>("/api/audit", { staffToken: staff.token, from, to, group: "" })).entries); }
    catch (e) { setError((e as Error).message); setEntries(null); }
    finally { guard.current = false; setBusy(false); }
  }
  return <>
    <CashierNav/>
    {!can("auditView") ? <p className="alert" role="status">{managerOnly("auditView") ? "操作ログは責任者だけが見られます。画面上部で責任者のIDとパスに切り替えてください。" : "担当者を設定すると操作ログを見られます。画面上部の「IDとパスを入力」から設定してください。"}</p> : <>
      <form className="management-panel audit-filter" onSubmit={e => { e.preventDefault(); void load(); }}>
        <label>開始日<input type="date" required value={from} disabled={busy} onChange={e => setFrom(e.target.value)}/></label>
        <label>終了日<input type="date" required value={to} min={from} disabled={busy} onChange={e => setTo(e.target.value)}/></label>
        <button disabled={busy || !online}>{busy ? "読み込み中…" : "ログを表示"}</button>
        {entries && <button type="button" className="secondary" onClick={() => downloadCsv(toCsv([["日時（日本時間）", "操作", "担当者", "対象", "内容", "端末アカウント"], ...shown.map(e => [time(e.at), AUDIT_ACTIONS[e.action] ?? e.action, e.staffName ?? "", e.target?.label ?? e.target?.id ?? "", describe(e), e.uid])]), `audit-${from}-${to}.csv`)}>CSV出力</button>}
      </form>
      <div className="audit-groups" role="radiogroup" aria-label="操作の種類">{[{ label: "すべて", prefix: "" }, ...AUDIT_GROUPS].map(g => <button type="button" key={g.prefix} role="radio" aria-checked={group === g.prefix} className={group === g.prefix ? "" : "secondary"} onClick={() => setGroup(g.prefix)}>{g.label}</button>)}</div>
      {error && <Toast key={error} tone="error" onClose={() => setError("")}>{error}</Toast>}
      <section className="management-panel audit-panel">
        <div className="audit-row audit-head"><span>日時</span><span>操作</span><span>担当者</span><span>対象</span><span>内容</span></div>
        <div className="audit-list" ref={paging.ref}>{entries === null ? <p className="empty">期間を選んで「ログを表示」を押してください。</p> : !shown.length ? <p className="empty">この期間の操作ログはありません。</p>
          : paging.visible.map(e => <button type="button" key={e.id} className={`audit-row ${e.action.includes("failed") || e.action.includes("locked") ? "warn" : ""}`} onClick={() => setDetail(e)}>
            <span>{time(e.at)}</span><span>{AUDIT_ACTIONS[e.action] ?? e.action}</span><span>{e.staffName ?? "—"}</span><span>{e.target?.label ?? "—"}</span><span className="audit-detail">{describe(e)}</span>
          </button>)}</div>
        {shown.length > 0 && <Pager page={paging.page} pageCount={paging.pageCount} onPrev={paging.prev} onNext={paging.next}/>}
      </section>
    </>}
    <ConfirmDialog open={!!detail} title={detail ? AUDIT_ACTIONS[detail.action] ?? detail.action : ""} confirmLabel="閉じる" hideCancel onCancel={() => setDetail(null)} onConfirm={() => setDetail(null)}>
      {detail && <dl className="info-list">
        <div><dt>日時</dt><dd>{time(detail.at)}</dd></div>
        <div><dt>担当者</dt><dd>{detail.staffName ?? "—"}</dd></div>
        <div><dt>対象</dt><dd>{detail.target?.label ?? "—"}</dd></div>
        {Object.entries(detail.details ?? {}).map(([key, value]) => <div key={key}><dt>{DETAIL_LABELS[key] ?? key}</dt><dd>{format(key, value)}</dd></div>)}
        <div><dt>端末アカウント</dt><dd className="audit-uid">{detail.uid}</dd></div>
      </dl>}
    </ConfirmDialog>
  </>;
}
