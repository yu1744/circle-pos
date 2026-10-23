import { z } from "zod";
import { businessDate } from "@/lib/orders/domain";
import { toCsv } from "@/lib/csv";
import { taxBreakdown, TAX_RATES } from "@/lib/orders/tax";
import type { Order } from "@/types/order";

const dateSchema = z.iso.date();
export const salesRangeSchema = z.object({ from: dateSchema, to: dateSchema }).refine(value => value.from <= value.to, { message: "開始日と終了日を確認してください。" });
export function salesBounds(input: unknown) {
  const { from, to } = salesRangeSchema.parse(input);
  return { from, to, start: Date.parse(`${from}T00:00:00+09:00`), end: Date.parse(`${to}T00:00:00+09:00`) + 86_400_000 };
}
/**
 * 期間の売上。会計した日に売上へ入れ、会計取消（現金返金）は取り消した日にマイナスで入れる（レジの精算と同じ考え方）。
 * こうすると、日をまたいで取り消しても、各日の売上が精算レポートの「現金売上 − 現金返金 ＋ Square売上」と一致する。
 * 件数・税率別・商品別・担当者別（会計した担当者）も同じく、取り消した日に差し引く。
 */
export function summarizeSales(orders: Order[], start: number, end: number) {
  const hourly = new Map<string, { date: string; hour: number; count: number; amount: number; cash: number; square: number }>();
  const daily = new Map<string, { date: string; count: number; amount: number; cash: number; square: number }>();
  const products = new Map<string, { id: string; name: string; quantity: number; amount: number }>();
  // 担当者IDで合算する（名前を変えても同じ人として数える）。担当者機能より前の注文は「担当者なし」にまとめる。
  const staff = new Map<string, { id: string; name: string; count: number; amount: number; cash: number; square: number }>();
  let amount = 0, count = 0, cash = 0, square = 0, discount = 0, refunds = 0, refundCount = 0;
  // 税率ごとの売上（税込・割引後）と消費税額。注文ごとに切り捨てた税額を合計する。
  const taxes = new Map(TAX_RATES.map(rate => [rate, { rate, amount: 0, tax: 0 }]));
  const inRange = (at: number | null | undefined): at is number => typeof at === "number" && at >= start && at < end;
  const entries = [
    ...orders.filter(o => (o.paymentStatus === "paid" || o.paymentStatus === "refunded") && inRange(o.paidAt)).map(order => ({ order, at: order.paidAt!, sign: 1 })),
    ...orders.filter(o => o.paymentStatus === "refunded" && inRange(o.refundedAt)).map(order => ({ order, at: order.refundedAt!, sign: -1 })),
  ].sort((a, b) => a.at - b.at || a.order.id.localeCompare(b.order.id) || b.sign - a.sign);
  for (const { order, at, sign } of entries) {
    const total = sign * order.totalAmount, isCash = order.paymentMethod === "cash", isSquare = order.paymentMethod === "square";
    amount += total; count += sign; discount += sign * (order.discountAmount ?? 0);
    if (sign < 0) { refunds += order.totalAmount; refundCount++; }
    for (const t of taxBreakdown(order.items, order.discountAmount ?? 0, order.taxMode)) { const sum = taxes.get(t.rate)!; sum.amount += sign * t.amount; sum.tax += sign * t.tax; }
    if (isCash) cash += total;
    if (isSquare) square += total;
    const date = businessDate(new Date(at));
    const day = daily.get(date) ?? { date, count: 0, amount: 0, cash: 0, square: 0 };
    day.count += sign; day.amount += total;
    if (isCash) day.cash += total;
    if (isSquare) day.square += total;
    daily.set(date, day);
    const hour = new Date(at + 9 * 60 * 60 * 1000).getUTCHours();
    const key = `${date}-${hour}`;
    const bucket = hourly.get(key) ?? { date, hour, count: 0, amount: 0, cash: 0, square: 0 };
    bucket.count += sign; bucket.amount += total;
    if (isCash) bucket.cash += total;
    if (isSquare) bucket.square += total;
    hourly.set(key, bucket);
    const staffKey = order.paidStaffId ?? "";
    const person = staff.get(staffKey) ?? { id: staffKey, name: order.paidStaffName ?? "担当者なし", count: 0, amount: 0, cash: 0, square: 0 };
    if (order.paidStaffName) person.name = order.paidStaffName;
    person.count += sign; person.amount += total;
    if (isCash) person.cash += total;
    if (isSquare) person.square += total;
    staff.set(staffKey, person);
    for (const item of order.items) {
      const product = products.get(item.productId) ?? { id: item.productId, name: item.name, quantity: 0, amount: 0 };
      product.name = item.name; product.quantity += sign * item.quantity; product.amount += sign * item.price * item.quantity;
      products.set(item.productId, product);
    }
  }
  return { amount, count, cash, square, discount, refunds, refundCount, taxes: [...taxes.values()], hourly: [...hourly.values()].sort((a, b) => a.date.localeCompare(b.date) || a.hour - b.hour), daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)), products: [...products.values()].sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id)),
    staff: [...staff.values()].sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id)) };
}
export type Cancellation = { id: string; callNumber: string; at: number; kind: "cancel" | "refund"; amount: number; reason: string; staffName: string };
/** 期間内のキャンセル（未会計）と会計取消（現金返金）。キャンセル日時の新しい順。 */
export function summarizeCancellations(orders: Order[], start: number, end: number): Cancellation[] {
  return orders.filter(o => o.fulfillmentStatus === "cancelled" && typeof o.cancelledAt === "number" && o.cancelledAt >= start && o.cancelledAt < end)
    .map(o => ({ id: o.id, callNumber: o.callNumber, at: o.cancelledAt!, kind: o.paymentStatus === "refunded" ? "refund" as const : "cancel" as const, amount: o.totalAmount,
      reason: o.paymentStatus === "refunded" ? o.refundReason ?? "" : o.cancelReason ?? "", staffName: (o.paymentStatus === "refunded" ? o.refundStaffName : o.cancelStaffName) ?? "担当者なし" }))
    .sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
}
export type SalesReport = ReturnType<typeof summarizeSales> & { cancellations: Cancellation[]; from: string; to: string; generatedAt: number };
const time = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(at);
export function salesCsv(report: SalesReport) {
  const rows: (string | number)[][] = [
    ["集計開始日（日本時間）", report.from, "集計終了日（日本時間）", report.to],
    ["会計した日に計上・税込。会計取消（現金返金）は取り消した日に差し引く。Square側の返金は未反映。"],
    ["売上", "会計件数", "現金", "Square", "割引", "会計取消（返金）", "会計取消の件数"], [report.amount, report.count, report.cash, report.square, report.discount, -report.refunds, report.refundCount], [],
    ["税率", "対象額（税込・割引後）", "消費税額"], ...report.taxes.map(t => [`${t.rate}%`, t.amount, t.tax]), [],
    ["会計日", "会計件数", "売上", "現金", "Square"], ...report.daily.map(d => [d.date, d.count, d.amount, d.cash, d.square]), [],
    ["商品ID", "商品名（期間内の最新会計時）", "販売数", "売上（割引前）"], ...report.products.map(p => [p.id, p.name, p.quantity, p.amount]), [],
    ["担当者ID", "担当者名（期間内の最新会計時）", "会計件数", "売上", "現金", "Square"], ...report.staff.map(s => [s.id, s.name, s.count, s.amount, s.cash, s.square]), [],
    ["キャンセル・取消日時（日本時間）", "呼出番号", "種類", "金額", "理由", "担当者"], ...report.cancellations.map(c => [time(c.at), c.callNumber, c.kind === "refund" ? "会計取消（現金返金）" : "キャンセル（未会計）", c.amount, c.reason, c.staffName]),
  ];
  return toCsv(rows);
}
/**
 * 売上のレシート（売上報告）の項目と値。合計・支払方法・税率別・日別・商品別・担当者別・キャンセルを、80mm 紙に収まる行で出す。
 * 金額は画面・CSVと同じ集計結果をそのまま使う。
 */
export function salesRows(report: SalesReport): [string, string][] {
  const yen = (amount: number) => `${amount < 0 ? "−" : ""}¥${Math.abs(amount).toLocaleString("ja-JP")}`;
  const section = (title: string): [string, string] => [`【${title}】`, ""];
  return [
    ["集計期間", report.from === report.to ? report.from : `${report.from} 〜 ${report.to}`],
    ["売上（税込）", yen(report.amount)], ["会計件数", `${report.count}件`], ["現金", yen(report.cash)], ["Square", yen(report.square)], ["割引", yen(report.discount)],
    ...(report.refundCount ? [["会計取消（返金）", `${report.refundCount}件 ${yen(-report.refunds)}`] as [string, string]] : []),
    section("税率別"), ...report.taxes.map(t => [`${t.rate}%対象 ${yen(t.amount)}`, `税 ${yen(t.tax)}`] as [string, string]),
    ...(report.daily.length > 1 ? [section("日別"), ...report.daily.map(d => [`${d.date}（${d.count}件）`, yen(d.amount)] as [string, string])] : []),
    section("商品別"), ...report.products.map(p => [`${p.name} ×${p.quantity}`, yen(p.amount)] as [string, string]),
    section("担当者別"), ...report.staff.map(s => [`${s.name}（${s.count}件）`, yen(s.amount)] as [string, string]),
    ["キャンセル・会計取消", `${report.cancellations.length}件 ${yen(report.cancellations.reduce((sum, c) => sum + c.amount, 0))}`],
  ];
}
