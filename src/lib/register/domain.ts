import { z } from "zod";
import { toCsv } from "@/lib/csv";
import { staffTokenSchema } from "@/lib/staff/domain";
import type { Order, RegisterEvent, RegisterSession, SessionSummary } from "@/types/order";
import { TAX_RATES, subtotalOf, taxBreakdown } from "@/lib/orders/tax";
import { businessDate } from "@/lib/orders/domain";

/** 日本円の金種。点検・精算ではこの順に枚数を入力する。 */
export const DENOMINATIONS = [10000, 5000, 2000, 1000, 500, 100, 50, 10, 5, 1] as const;
/** 1金種あたりの枚数の上限。打ち間違い（桁の多い入力）をそのまま通さないため、現実的な枚数に抑える。 */
export const MAX_PIECES = 999;
const amount = z.number().int().min(0).max(10_000_000);
export const denominationsSchema = z.object(Object.fromEntries(DENOMINATIONS.map(d => [String(d), z.number().int().min(0).max(MAX_PIECES)]))) as z.ZodType<Record<string, number>>;
const requestId = z.uuid();
export const openSchema = z.object({ requestId, staffToken: staffTokenSchema, denominations: denominationsSchema });
export const movementSchema = z.object({ requestId, staffToken: staffTokenSchema, type: z.enum(["pay-in", "pay-out"]), amount: amount.min(1), reason: z.string().trim().min(1).max(200) });
export const checkSchema = z.object({ requestId, staffToken: staffTokenSchema, denominations: denominationsSchema });
/** squareReported は Square アプリで確かめたこの営業の売上（返金を差し引いた額）。 */
export const closeSchema = z.object({ requestId, staffToken: staffTokenSchema, denominations: denominationsSchema, carryOver: amount, squareReported: amount.nullable().optional() });

export function countCash(denominations: Record<string, number>) {
  return DENOMINATIONS.reduce((sum, d) => sum + d * (denominations[String(d)] ?? 0), 0);
}
/** ドロアに理論上あるはずの現金。釣銭準備金＋現金売上＋入金−出金−現金返金。 */
export function expectedCash(session: Pick<RegisterSession, "openingFloat" | "cashSales" | "cashRefunds" | "payIn" | "payOut">) {
  return session.openingFloat + session.cashSales - session.cashRefunds + session.payIn - session.payOut;
}
export function settle(session: Pick<RegisterSession, "openingFloat" | "cashSales" | "cashRefunds" | "payIn" | "payOut">, denominations: Record<string, number>, carryOver: number) {
  const counted = countCash(denominations);
  if (carryOver > counted) throw new Error("繰越準備金は実際の現金残高以下にしてください。");
  const expected = expectedCash(session);
  return { counted, expected, difference: counted - expected, carryOver, deposit: counted - carryOver };
}
/**
 * 精算を止める注文。受け渡し前の注文が残ったまま締めると、売上・現金がどの営業にも入らない注文ができ、
 * 次の営業では呼出番号も A-01 から振り直すため番号が重なる。一般的な POS のレジ締めと同じく、すべて片付けてから締める。
 * 精算でこの決まりを守っていれば残らないが、決まりより前に残った注文があればレジ開けも止める（番号が重なるため）。
 * - 未会計：受付・会計で会計するか、取消（void）する
 * - Square の結果確認待ち：受付・会計で照合する
 * - 会計済み・受け渡し前：商品を渡して「手渡し・注文完了」にするか、会計を取り消す
 */
export function closeBlockers<T extends Pick<Order, "callNumber" | "paymentStatus" | "fulfillmentStatus">>(orders: T[]) {
  const pending = orders.filter(o => o.fulfillmentStatus === "pending");
  return {
    unpaid: pending.filter(o => o.paymentStatus === "unpaid"),
    processing: pending.filter(o => o.paymentStatus === "processing"),
    paid: pending.filter(o => o.paymentStatus === "paid"),
    total: pending.length,
  };
}
export function closeBlockMessage(blockers: ReturnType<typeof closeBlockers<Pick<Order, "callNumber" | "paymentStatus" | "fulfillmentStatus">>>, action: "精算" | "レジ開け" = "精算") {
  const parts = [[blockers.unpaid, "未会計"], [blockers.processing, "Square決済の確認待ち"], [blockers.paid, "会計済み・受け渡し前"]] as const;
  const list = parts.filter(([orders]) => orders.length).map(([orders, label]) => `${label} ${orders.length}件（${orders.slice(0, 3).map(o => o.callNumber).join("・")}${orders.length > 3 ? " ほか" : ""}）`);
  return `受け渡し前の注文が残っているため${action}できません：${list.join("、")}。受付・会計で会計・手渡し・取消を済ませてから${action}してください。`;
}
/**
 * Square の照合。Square アプリで確かめた売上と、このシステムに記録した Square 売上の差（アプリ − システム）。
 * Square 側で返金した分や、このシステムで照合していない決済があると差が出る。現金の過不足と同じく、差があっても精算は止めずに記録する。
 * Square 売上がある営業では入力を必須にする（入れずに締めると、ずれに気づく機会がなくなる）。
 */
export function squareCheck(session: Pick<RegisterSession, "squareSales">, reported: number | null | undefined) {
  if (reported === null || reported === undefined) {
    if (session.squareSales > 0) throw new Error("Squareアプリで確かめた売上を入力してください。");
    return { squareReported: null, squareDifference: null };
  }
  return { squareReported: reported, squareDifference: reported - session.squareSales };
}
const yen = (amount: number) => new Intl.NumberFormat("ja-JP", { style: "currency", currency: "JPY" }).format(amount);
const signed = (amount: number) => amount === 0 ? yen(0) : `${amount > 0 ? "+" : "−"}${yen(Math.abs(amount))}`;
const time = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);
/**
 * 営業の売上の内訳を作る。paid はこの営業で会計した注文（あとで取り消したものも含む）、refunded はこの営業で会計を取り消した注文。
 * 取消は取り消した営業で差し引く（会計した営業の売上はそのまま）。金額・件数・点数・税・商品別は、取消の分を差し引いた値にする。
 */
export function summarizeSession(paid: Order[], refunded: Order[], openedAt: number): SessionSummary {
  const sign = (list: Order[], value: (o: Order) => number) => list.reduce((sum, o) => sum + value(o), 0);
  const gross = sign(paid, o => o.subtotal ?? subtotalOf(o.items)), discount = sign(paid, o => o.discountAmount ?? 0);
  const sales = sign(paid, o => o.totalAmount), refunds = sign(refunded, o => o.totalAmount), net = sales - refunds;
  const count = paid.length - refunded.length;
  const quantity = (o: Order) => o.items.reduce((sum, i) => sum + i.quantity, 0);
  const taxes = new Map(TAX_RATES.map(rate => [rate as number, { rate: rate as number, amount: 0, tax: 0 }]));
  const products = new Map<string, { name: string; quantity: number; amount: number }>();
  for (const [list, k] of [[paid, 1], [refunded, -1]] as const) for (const o of list) {
    for (const t of taxBreakdown(o.items, o.discountAmount ?? 0, o.taxMode)) { const sum = taxes.get(t.rate)!; sum.amount += k * t.amount; sum.tax += k * t.tax; }
    for (const i of o.items) { const p = products.get(i.productId) ?? { name: i.name, quantity: 0, amount: 0 }; p.quantity += k * i.quantity; p.amount += k * i.price * i.quantity; products.set(i.productId, p); }
  }
  const method = (m: "cash" | "square") => ({ method: m, count: paid.filter(o => o.paymentMethod === m).length - refunded.filter(o => o.paymentMethod === m).length,
    amount: sign(paid.filter(o => o.paymentMethod === m), o => o.totalAmount) - sign(refunded.filter(o => o.paymentMethod === m), o => o.totalAmount) });
  return {
    businessDate: businessDate(new Date(openedAt)),
    gross, discount, discountCount: paid.filter(o => (o.discountAmount ?? 0) > 0).length,
    couponCount: paid.filter(o => o.couponCode).length, couponDiscount: sign(paid.filter(o => o.couponCode), o => o.discountAmount ?? 0),
    sales, refunds, refundCount: refunded.length, net,
    count, items: sign(paid, quantity) - sign(refunded, quantity), average: count > 0 ? Math.round(net / count) : 0,
    methods: [method("cash"), method("square")],
    taxes: [...taxes.values()].filter(t => t.amount !== 0).sort((a, b) => b.rate - a.rate),
    products: [...products.values()].filter(p => p.quantity !== 0 || p.amount !== 0).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)),
  };
}
const METHOD_NAMES = { cash: "現金", square: "Square" } as const;
/** 精算番号の表示（No.0001）。 */
export const closeNumberLabel = (value: number) => `No.${String(value).padStart(4, "0")}`;

/**
 * 精算レポートの項目と値。画面のレポートとレシートプリンタの印刷で同じものを使う。値が空の行は小見出し（【…】）。
 * 一般的な精算レポート（Z レポート）にならい、売上（割引前・割引・取消・純売上）、件数・点数・客単価、税率別、支払方法別、現金の管理、商品別の順に並べる。
 * 売上の内訳（summary）は精算のときに作るので、この項目より前の営業は現金と Square の欄だけを出す。
 */
export function reportRows(session: RegisterSession): [string, string][] {
  const s = session.summary;
  if (!s) return legacyReportRows(session);
  const section = (title: string): [string, string] => [`【${title}】`, ""];
  return [
    ["営業日", s.businessDate],
    ...(session.closeNumber ? [["精算番号", closeNumberLabel(session.closeNumber)] as [string, string]] : []),
    ["営業時間", `${time(session.openedAt)} 〜 ${session.closedAt ? time(session.closedAt) : ""}`],
    ["担当者（レジ開け／精算）", `${session.openedStaffName ?? "—"} ／ ${session.closedStaffName ?? "—"}`],
    section("売上"),
    ["総売上（割引前）", yen(s.gross)],
    ["割引", `${s.discountCount}件 −${yen(s.discount)}`],
    ...(s.couponCount ? [["　うちクーポン", `${s.couponCount}件 −${yen(s.couponDiscount)}`] as [string, string]] : []),
    ["会計取消（返金）", `${s.refundCount}件 −${yen(s.refunds)}`],
    ["純売上（税込）", yen(s.net)],
    ["会計件数", `${s.count}件`], ["点数", `${s.items}点`], ["客単価", yen(s.average)],
    section("税率別"), ...(s.taxes.length ? s.taxes.map(t => [`${t.rate}%対象 ${yen(t.amount)}`, `税 ${yen(t.tax)}`] as [string, string]) : [["売上なし", "—"] as [string, string]]),
    section("支払方法別"), ...s.methods.map(m => [`${METHOD_NAMES[m.method]}（${m.count}件）`, yen(m.amount)] as [string, string]),
    section("現金"),
    ["釣銭準備金", yen(session.openingFloat)], ["現金売上", yen(session.cashSales)], ["入金", yen(session.payIn)], ["出金", `−${yen(session.payOut)}`], ["現金返金", `−${yen(session.cashRefunds)}`],
    ["理論在高", yen(session.expected ?? expectedCash(session))], ["実現金残高", yen(session.counted ?? 0)], ["過不足", signed(session.difference ?? 0)],
    ["繰越準備金", yen(session.carryOver ?? 0)], ["銀行預入金", yen(session.deposit ?? 0)],
    section("Square"),
    ["Square売上", yen(session.squareSales)],
    ["Square売上（アプリで確認）", typeof session.squareReported === "number" ? yen(session.squareReported) : "未入力"], ["Square差額", typeof session.squareDifference === "number" ? signed(session.squareDifference) : "—"],
    section("取消"),
    ["未会計の注文取消", `${session.voidCount ?? 0}件 ${yen(session.voidAmount ?? 0)}`],
    section("商品別"), ...(s.products.length ? s.products.map(p => [`${p.name} ×${p.quantity}`, yen(p.amount)] as [string, string]) : [["売上なし", "—"] as [string, string]]),
  ];
}
/** 売上の内訳を作る前の営業の精算レポート（現金と Square の欄だけ）。 */
function legacyReportRows(session: RegisterSession): [string, string][] {
  return [
    ["営業時間", `${time(session.openedAt)} 〜 ${session.closedAt ? time(session.closedAt) : ""}`],
    ["担当者（レジ開け／精算）", `${session.openedStaffName ?? "—"} ／ ${session.closedStaffName ?? "—"}`],
    ["釣銭準備金", yen(session.openingFloat)], ["現金売上", yen(session.cashSales)], ["入金", yen(session.payIn)], ["出金", `−${yen(session.payOut)}`], ["現金返金", `−${yen(session.cashRefunds)}`],
    ["理論在高", yen(session.expected ?? expectedCash(session))], ["実現金残高", yen(session.counted ?? 0)], ["過不足", signed(session.difference ?? 0)],
    ["繰越準備金", yen(session.carryOver ?? 0)], ["銀行預入金", yen(session.deposit ?? 0)],
    ["Square売上", yen(session.squareSales)],
    ["Square売上（アプリで確認）", typeof session.squareReported === "number" ? yen(session.squareReported) : "未入力"], ["Square差額", typeof session.squareDifference === "number" ? signed(session.squareDifference) : "—"], ["売上合計", yen(session.cashSales + session.squareSales - session.cashRefunds)], ["会計件数", `${session.salesCount}件`], ["取消件数", `${session.refundCount}件`],
    ["未会計の注文取消", `${session.voidCount ?? 0}件 ${yen(session.voidAmount ?? 0)}`],
  ];
}
/** 金種ごとの枚数の行（0枚の金種は出さない）。点検・精算のレシートで、数えた中身を残すために使う。 */
export function denominationRows(denominations: Record<string, number> | undefined): [string, string][] {
  return DENOMINATIONS.filter(d => (denominations?.[String(d)] ?? 0) > 0).map(d => [`${yen(d)} × ${denominations![String(d)]}枚`, yen(d * denominations![String(d)])]);
}
/** 点検のレシートの項目と値。数えた時点の理論在高・実現金残高・過不足と、売上の内訳。 */
export function checkRows(session: Pick<RegisterSession, "openedAt" | "openingFloat" | "cashSales" | "cashRefunds" | "payIn" | "payOut" | "squareSales">, check: { createdAt: number; amount: number; expected?: number; difference?: number; staffName?: string; denominations?: Record<string, number> }): [string, string][] {
  return [
    ["点検日時", time(check.createdAt)], ["担当者", check.staffName ?? "—"], ["営業の開始", time(session.openedAt)],
    ["釣銭準備金", yen(session.openingFloat)], ["現金売上", yen(session.cashSales)], ["入金", yen(session.payIn)], ["出金", `−${yen(session.payOut)}`], ["現金返金", `−${yen(session.cashRefunds)}`],
    ["理論在高", yen(check.expected ?? expectedCash(session))], ["実現金残高", yen(check.amount)], ["過不足", signed(check.difference ?? 0)],
    ["Square売上", yen(session.squareSales)],
    ...(check.denominations ? [["数えた金種", ""] as [string, string], ...denominationRows(check.denominations)] : []),
  ];
}
/** 精算のレシート。精算レポートの項目に、精算のときに数えた金種を添える。 */
export function closeReceiptRows(session: RegisterSession): [string, string][] {
  return [...reportRows(session), ...(session.denominations ? [["数えた金種", ""] as [string, string], ...denominationRows(session.denominations)] : [])];
}
export const emptySession = { cashSales: 0, cashRefunds: 0, payIn: 0, payOut: 0, squareSales: 0, salesCount: 0, refundCount: 0, voidCount: 0, voidAmount: 0 };

const EVENT_NAMES: Record<RegisterEvent["type"], string> = { open: "レジ開け", "pay-in": "入金", "pay-out": "出金", check: "点検", close: "精算", refund: "会計取消（返金）" };
const jst = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(at);
/** 精算レポートの CSV の、売上の内訳の部分（内訳を作る前の営業は出さない）。 */
function summaryCsv(session: RegisterSession): (string | number)[][] {
  const s = session.summary;
  if (!s) return [];
  return [
    ["営業日", s.businessDate, "精算番号", session.closeNumber ? closeNumberLabel(session.closeNumber) : ""],
    ["総売上（割引前）", "割引", "割引件数", "うちクーポン", "クーポン件数", "会計取消（返金）", "取消件数", "純売上（税込）", "会計件数", "点数", "客単価"],
    [s.gross, -s.discount, s.discountCount, -s.couponDiscount, s.couponCount, -s.refunds, s.refundCount, s.net, s.count, s.items, s.average], [],
    ["税率", "対象額（税込・割引後）", "消費税額"], ...s.taxes.map(t => [`${t.rate}%`, t.amount, t.tax]), [],
    ["支払方法", "件数", "金額"], ...s.methods.map(m => [METHOD_NAMES[m.method], m.count, m.amount]), [],
    ["商品名", "販売数", "売上（割引前）"], ...s.products.map(p => [p.name, p.quantity, p.amount]), [],
  ];
}
/** 精算レポートのCSV。集計・金種・その営業の記録を1つのファイルにまとめる。 */
export function sessionCsv(session: RegisterSession, events: RegisterEvent[]) {
  const pieces = (counts?: Record<string, number>) => DENOMINATIONS.map(d => counts?.[String(d)] ?? 0);
  return toCsv([
    ["精算レポート"],
    ["レジ開け（日本時間）", jst(session.openedAt), "担当者", session.openedStaffName ?? ""],
    ["精算（日本時間）", session.closedAt ? jst(session.closedAt) : "未精算", "担当者", session.closedStaffName ?? ""], [],
    ["釣銭準備金", "現金売上", "入金", "出金", "現金返金", "理論在高", "実現金残高", "過不足", "繰越準備金", "銀行預入金", "Square売上", "売上合計", "会計件数", "取消件数", "未会計取消件数", "未会計取消金額", "Square売上（アプリで確認）", "Square差額"],
    [session.openingFloat, session.cashSales, session.payIn, session.payOut, session.cashRefunds, session.expected ?? expectedCash(session), session.counted ?? "", session.difference ?? "", session.carryOver ?? "", session.deposit ?? "",
      session.squareSales, session.cashSales + session.squareSales - session.cashRefunds, session.salesCount, session.refundCount, session.voidCount ?? 0, session.voidAmount ?? 0, session.squareReported ?? "", session.squareDifference ?? ""], [],
    ...summaryCsv(session),
    ["金種", ...DENOMINATIONS.map(String)], ["レジ開けの枚数", ...pieces(session.openingDenominations)], ["精算の枚数", ...pieces(session.denominations)], [],
    ["日時（日本時間）", "内容", "金額", "過不足", "呼出番号", "理由", "担当者"],
    ...[...events].sort((a, b) => a.createdAt - b.createdAt).map(e => [jst(e.createdAt), EVENT_NAMES[e.type], e.type === "pay-out" || e.type === "refund" ? -e.amount : e.amount, e.difference ?? "", e.callNumber ?? "", e.reason ?? "", e.staffName ?? ""]),
  ]);
}
