import { z } from "zod";
import { businessDate } from "@/lib/orders/domain";
import type { Order } from "@/types/order";

const dateSchema = z.iso.date();
export const salesRangeSchema = z.object({ from: dateSchema, to: dateSchema }).refine(value => value.from <= value.to, { message: "開始日と終了日を確認してください。" });
export function salesBounds(input: unknown) {
  const { from, to } = salesRangeSchema.parse(input);
  return { from, to, start: Date.parse(`${from}T00:00:00+09:00`), end: Date.parse(`${to}T00:00:00+09:00`) + 86_400_000 };
}
export function summarizeSales(orders: Order[], start: number, end: number) {
  const hourly = new Map<string, { date: string; hour: number; count: number; amount: number; cash: number; square: number }>();
  const daily = new Map<string, { date: string; count: number; amount: number; cash: number; square: number }>();
  const products = new Map<string, { id: string; name: string; quantity: number; amount: number }>();
  let amount = 0, count = 0, cash = 0, square = 0;
  const paid = orders.filter(order => order.paymentStatus === "paid" && order.paidAt !== null && order.paidAt >= start && order.paidAt < end).sort((a, b) => a.paidAt! - b.paidAt! || a.id.localeCompare(b.id));
  for (const order of paid) {
    amount += order.totalAmount; count++;
    if (order.paymentMethod === "cash") cash += order.totalAmount;
    if (order.paymentMethod === "square") square += order.totalAmount;
    const date = businessDate(new Date(order.paidAt!));
    const day = daily.get(date) ?? { date, count: 0, amount: 0, cash: 0, square: 0 };
    day.count++; day.amount += order.totalAmount;
    if (order.paymentMethod === "cash") day.cash += order.totalAmount;
    if (order.paymentMethod === "square") day.square += order.totalAmount;
    daily.set(date, day);
    const hour = new Date(order.paidAt! + 9 * 60 * 60 * 1000).getUTCHours();
    const key = `${date}-${hour}`;
    const bucket = hourly.get(key) ?? { date, hour, count: 0, amount: 0, cash: 0, square: 0 };
    bucket.count++; bucket.amount += order.totalAmount;
    if (order.paymentMethod === "cash") bucket.cash += order.totalAmount;
    if (order.paymentMethod === "square") bucket.square += order.totalAmount;
    hourly.set(key, bucket);
    for (const item of order.items) {
      const product = products.get(item.productId) ?? { id: item.productId, name: item.name, quantity: 0, amount: 0 };
      product.name = item.name; product.quantity += item.quantity; product.amount += item.price * item.quantity;
      products.set(item.productId, product);
    }
  }
  return { amount, count, cash, square, hourly: [...hourly.values()].sort((a, b) => a.date.localeCompare(b.date) || a.hour - b.hour), daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)), products: [...products.values()].sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id)) };
}
export type SalesReport = ReturnType<typeof summarizeSales> & { from: string; to: string; generatedAt: number };
export function salesCsv(report: SalesReport) {
  const rows: (string | number)[][] = [
    ["集計開始日（日本時間）", report.from, "集計終了日（日本時間）", report.to],
    ["会計完了分・税込。取り消した会計（現金返金）は除外。Square側の返金は未反映。"],
    ["売上", "会計件数", "現金", "Square"], [report.amount, report.count, report.cash, report.square], [],
    ["会計日", "会計件数", "売上", "現金", "Square"], ...report.daily.map(d => [d.date, d.count, d.amount, d.cash, d.square]), [],
    ["商品ID", "商品名（期間内の最新会計時）", "販売数", "売上"], ...report.products.map(p => [p.id, p.name, p.quantity, p.amount]),
  ];
  return "\uFEFF" + rows.map(row => row.map(value => {
    const text = String(value);
    const safe = typeof value === "string" && /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
    return `"${safe.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n");
}
