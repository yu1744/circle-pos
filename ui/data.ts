import type { Call, Order, Product, RegisterEvent, RegisterSession, Staff } from "../src/types/order";

const now = Date.parse("2026-10-19T12:00:00+09:00");
const names = ["焼きそば", "たこ焼き（8個）", "フランクフルト", "チョコバナナ", "ラムネ", "かき氷 いちご", "からあげ", "ポテト", "わたあめ", "お茶"];
export const products: Product[] = names.map((name, i) => ({
  id: `p${i}`, name, price: [400, 500, 300, 250, 150, 300, 400, 300, 200, 120][i], category: i < 3 || i === 6 || i === 7 ? "フード" : i === 4 || i === 9 ? "ドリンク" : "スイーツ",
  sortOrder: i, isAvailable: i !== 3, isHidden: false, revision: 1, stock: i === 1 ? 4 : i === 2 ? 0 : null,
}));
export function order(i: number, changes: Partial<Order> = {}): Order {
  const items = [{ productId: "p0", name: "焼きそば", price: 400, quantity: 1 + (i % 2) }, ...(i % 3 === 0 ? [{ productId: "p1", name: "たこ焼き（8個）", price: 500, quantity: 1 }] : []), ...(i % 5 === 0 ? [{ productId: "p4", name: "ラムネ", price: 150, quantity: 2 }, { productId: "p6", name: "からあげ", price: 400, quantity: 1 }, { productId: "p7", name: "ポテト", price: 300, quantity: 1 }] : [])];
  return {
    id: `o${i}`, callNumber: `A-${String(i).padStart(2, "0")}`, businessDate: "2026-10-19", items,
    totalAmount: items.reduce((sum, item) => sum + item.price * item.quantity, 0),
    kitchenStatus: i % 4 === 0 ? "ready" : "queued", paymentStatus: i % 3 === 0 ? "paid" : "unpaid", paymentMethod: i % 3 === 0 ? "cash" : null,
    fulfillmentStatus: "pending", createdAt: now - i * 120_000, readyAt: i % 4 === 0 ? now - i * 60_000 : null, paidAt: i % 3 === 0 ? now - i * 30_000 : null, completedAt: null, activeAttemptId: null,
    ...(i % 3 === 0 ? { paidStaffId: "s1", paidStaffName: "相澤" } : {}), ...changes,
  };
}
export const orders = Array.from({ length: 24 }, (_, i) => order(i + 1));
export const staff: Staff[] = [
  { id: "s1", name: "相澤", code: "0001", hasPin: true, active: true, manager: true, sortOrder: 1, createdAt: now },
  { id: "s2", name: "佐藤", code: "0002", hasPin: true, active: true, manager: false, sortOrder: 2, createdAt: now },
  { id: "s3", name: "鈴木", code: "0003", hasPin: true, active: false, manager: false, sortOrder: 3, createdAt: now },
];
export const manager = { token: "a".repeat(64), staffId: "s1", staffName: "相澤", expiresAt: now + 3_600_000 * 24 * 365 * 10 };
export const clerk = { token: "b".repeat(64), staffId: "s2", staffName: "佐藤", expiresAt: now + 3_600_000 * 24 * 365 * 10 };
export const session: RegisterSession = { id: "r1", status: "open", openedAt: now - 3 * 3_600_000, openedBy: "u", openedStaffName: "相澤", openingFloat: 30000, cashSales: 48200, cashRefunds: 400, payIn: 5000, payOut: 1200, squareSales: 23100, salesCount: 112, refundCount: 1 };
export const events: RegisterEvent[] = [
  { id: "e1", type: "open", amount: 30000, createdAt: now - 3 * 3_600_000, createdBy: "u", staffName: "相澤" },
  { id: "e2", type: "pay-in", amount: 5000, reason: "釣銭の補充", createdAt: now - 2 * 3_600_000, createdBy: "u", staffName: "相澤" },
  { id: "e3", type: "refund", amount: 400, reason: "注文間違い", callNumber: "A-12", createdAt: now - 3_600_000, createdBy: "u", staffName: "相澤" },
  { id: "e4", type: "check", amount: 81500, expected: 81600, difference: -100, createdAt: now - 1_800_000, createdBy: "u", staffName: "佐藤" },
];
export const openState = { sessionId: "r1", openedAt: session.openedAt, lastCarryOver: 30000, updatedAt: now };
export const closedState = { sessionId: null, openedAt: null, lastCarryOver: 30000, updatedAt: now };
export const calls: Call[] = Array.from({ length: 18 }, (_, i) => ({ id: `c${i}`, callNumber: `A-${String(i + 1).padStart(2, "0")}`, status: i < 6 ? "ready" as const : "queued" as const, queuedAt: now - (18 - i) * 60_000, readyAt: i < 6 ? now - i * 30_000 : null }));
