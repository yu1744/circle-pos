import { test } from "node:test";
import assert from "node:assert/strict";
import { DENOMINATIONS, closeNumberLabel, countCash, expectedCash, reportRows, settle, summarizeSession } from "../src/lib/register/domain";
import { allocateDiscount, discountAmount, subtotalOf, taxBreakdown } from "../src/lib/orders/tax";
import { summarizeSales } from "../src/lib/sales/domain";
import type { Order, OrderItem } from "../src/types/order";

/**
 * 1回の営業（レジ開け〜精算）を乱数で何通りも再現し、精算の計算がドロアの現金と1円単位で一致するかを確かめる。
 * ドロアの現金は、精算の式とは別に「実際に出し入れした金額」を足し引きして数える。
 * 乱数は種を固定しているので、失敗したときも同じ営業を再現できる。
 */
function random(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
const MENU: Omit<OrderItem, "quantity">[] = [
  { productId: "p0", name: "焼きそば", price: 400, taxRate: 8 }, { productId: "p1", name: "たこ焼き", price: 500, taxRate: 8 },
  { productId: "p2", name: "ラムネ", price: 150, taxRate: 8 }, { productId: "p3", name: "ビール", price: 600, taxRate: 10 },
  { productId: "p4", name: "記念グッズ", price: 1280, taxRate: 10 }, { productId: "p5", name: "わたあめ", price: 199, taxRate: 8 },
];
/** 金額を金種の枚数に分ける（大きい金種から）。 */
function toDenominations(amount: number) {
  const counts: Record<string, number> = {};
  for (const d of DENOMINATIONS) { counts[String(d)] = Math.floor(amount / d); amount %= d; }
  return counts;
}
/** お客様が出す金額。ちょうど、または上の千円単位・1万円札。お釣りを返した残りがドロアに入る。 */
function tender(total: number, rand: () => number) {
  const options = [total, Math.ceil(total / 1000) * 1000, Math.ceil(total / 1000) * 1000 + 1000, Math.max(10000, Math.ceil(total / 10000) * 10000)];
  return options[Math.floor(rand() * options.length)];
}

function simulateDay(seed: number) {
  const rand = random(seed);
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];
  const openedAt = Date.parse("2026-10-19T09:00:00+09:00");
  const openingFloat = pick([0, 10000, 30000, 30500, 52345]);
  const session = { openingFloat, cashSales: 0, cashRefunds: 0, payIn: 0, payOut: 0, squareSales: 0, salesCount: 0, refundCount: 0 };
  let drawer = openingFloat;
  const orders: Order[] = [];
  for (let i = 0; i < 40 + Math.floor(rand() * 80); i++) {
    const at = openedAt + i * 60_000;
    const kind = rand();
    if (kind < 0.08) {
      // 入金（釣銭の補充）・出金（備品の購入）。出金はドロアにある分まで。
      const amount = 1 + Math.floor(rand() * 5000);
      if (rand() < 0.5) { session.payIn += amount; drawer += amount; }
      else if (amount <= drawer) { session.payOut += amount; drawer -= amount; }
      continue;
    }
    const items: OrderItem[] = Array.from({ length: 1 + Math.floor(rand() * 3) }, (_, n) => ({ ...MENU[(i + n * 2) % MENU.length], quantity: 1 + Math.floor(rand() * 4) }))
      .filter((item, index, list) => list.findIndex(other => other.productId === item.productId) === index);
    const subtotal = subtotalOf(items);
    // 割引は未会計のときだけ。割引後が0円になる割引はサーバーが拒否するので作らない。
    const discount = rand() < 0.2 ? discountAmount(subtotal, rand() < 0.5 ? { type: "amount", value: 1 + Math.floor(rand() * 300) } : { type: "percent", value: 1 + Math.floor(rand() * 50) }) : 0;
    const totalAmount = subtotal - (discount < subtotal ? discount : 0);
    const order: Order = {
      id: `o${i}`, callNumber: `A-${i}`, businessDate: "2026-10-19", items, totalAmount, subtotal, discountAmount: subtotal - totalAmount,
      kitchenStatus: "ready", paymentStatus: "unpaid", paymentMethod: null, fulfillmentStatus: "pending",
      createdAt: at, readyAt: at, paidAt: null, completedAt: null, activeAttemptId: null,
    };
    orders.push(order);
    const pay = rand();
    if (pay < 0.55) {
      // 現金：受け取った金額からお釣りを返す。ドロアに残るのは会計金額だけ。
      const given = tender(totalAmount, rand);
      drawer += given - (given - totalAmount);
      session.cashSales += totalAmount; session.salesCount++;
      Object.assign(order, { paymentStatus: "paid", paymentMethod: "cash", paidAt: at });
      // 一部は会計取消（現金返金）。ドロアから返す。
      if (rand() < 0.07) {
        drawer -= totalAmount;
        session.cashRefunds += totalAmount; session.refundCount++;
        Object.assign(order, { paymentStatus: "refunded", fulfillmentStatus: "cancelled", cancelledAt: at + 30_000, refundedAt: at + 30_000 });
      }
    } else if (pay < 0.85) {
      // Square はドロアの現金に関係しない。
      session.squareSales += totalAmount; session.salesCount++;
      Object.assign(order, { paymentStatus: "paid", paymentMethod: "square", paidAt: at });
    }
    // 残りは未会計のまま（精算には入らない）。
  }
  return { session, drawer, orders, openedAt };
}

test("どの営業でも、理論在高はドロアに実際にある現金と一致する", () => {
  for (let seed = 1; seed <= 3000; seed++) {
    const { session, drawer } = simulateDay(seed);
    assert.equal(expectedCash(session), drawer, `seed=${seed}`);
  }
});

test("数えた現金がドロアどおりなら過不足0、預入金＋繰越準備金＝実現金残高", () => {
  for (let seed = 1; seed <= 3000; seed++) {
    const { session, drawer } = simulateDay(seed);
    const counts = toDenominations(drawer);
    assert.equal(countCash(counts), drawer, `seed=${seed} 金種の合計`);
    const carryOver = Math.min(drawer, 30000);
    const result = settle(session, counts, carryOver);
    assert.equal(result.difference, 0, `seed=${seed}`);
    assert.equal(result.deposit + result.carryOver, result.counted, `seed=${seed}`);
  }
});

test("1枚の数え間違いは、その金種の額だけ過不足に出る", () => {
  for (let seed = 1; seed <= 500; seed++) {
    const { session, drawer } = simulateDay(seed);
    const counts = toDenominations(drawer);
    const denomination = DENOMINATIONS[seed % DENOMINATIONS.length];
    const more = settle(session, { ...counts, [denomination]: counts[denomination] + 1 }, 0);
    assert.equal(more.difference, denomination, `seed=${seed} 多い`);
    if (counts[denomination] > 0) assert.equal(settle(session, { ...counts, [denomination]: counts[denomination] - 1 }, 0).difference, -denomination, `seed=${seed} 少ない`);
  }
});

test("同じ営業の売上集計は、精算の現金売上−返金・Square売上と一致する", () => {
  for (let seed = 1; seed <= 1000; seed++) {
    const { session, orders, openedAt } = simulateDay(seed);
    const report = summarizeSales(orders, openedAt, openedAt + 86_400_000);
    assert.equal(report.cash, session.cashSales - session.cashRefunds, `seed=${seed} 現金`);
    assert.equal(report.square, session.squareSales, `seed=${seed} Square`);
    assert.equal(report.amount, session.cashSales - session.cashRefunds + session.squareSales, `seed=${seed} 売上合計`);
    assert.equal(report.count, session.salesCount - session.refundCount, `seed=${seed} 件数`);
    // 税率別の対象額を足すと売上に戻り、割引の合計も一致する。
    assert.equal(report.taxes.reduce((sum, t) => sum + t.amount, 0), report.amount, `seed=${seed} 税率別の合計`);
    assert.equal(report.discount, orders.filter(o => o.paymentStatus === "paid").reduce((sum, o) => sum + (o.discountAmount ?? 0), 0), `seed=${seed} 割引`);
  }
});

test("割引の税率別の配分は、どの金額でも合計が割引額に一致し、対象額を超えない", () => {
  const rand = random(42);
  for (let n = 0; n < 5000; n++) {
    const items = MENU.filter(() => rand() < 0.5).map(item => ({ ...item, quantity: 1 + Math.floor(rand() * 5) }));
    if (!items.length) continue;
    const subtotal = subtotalOf(items);
    const discount = Math.floor(rand() * subtotal);
    const groups = allocateDiscount(items, discount);
    assert.equal(groups.reduce((sum, g) => sum + g.discount, 0), discount, `n=${n}`);
    for (const g of groups) assert.ok(g.discount >= 0 && g.discount <= g.gross, `n=${n} rate=${g.rate}`);
    const taxes = taxBreakdown(items, discount);
    assert.equal(taxes.reduce((sum, t) => sum + t.amount, 0), subtotal - discount, `n=${n}`);
    for (const t of taxes) assert.ok(t.tax >= 0 && t.tax < t.amount || t.amount === 0, `n=${n} 税額`);
  }
});

test("精算の売上の内訳：純売上・支払方法別・税率別・件数は、レジの集計（現金売上−返金＋Square売上）と一致する", () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const { session, orders, openedAt } = simulateDay(seed);
    const paid = orders.filter(o => o.paymentStatus === "paid" || o.paymentStatus === "refunded"), refunded = orders.filter(o => o.paymentStatus === "refunded");
    const s = summarizeSession(paid, refunded, openedAt);
    assert.equal(s.net, session.cashSales - session.cashRefunds + session.squareSales, `seed=${seed} 純売上`);
    assert.equal(s.gross - s.discount, s.sales, `seed=${seed} 割引前−割引＝売上`);
    assert.equal(s.sales - s.refunds, s.net, `seed=${seed} 売上−取消＝純売上`);
    assert.equal(s.methods.find(m => m.method === "cash")!.amount, session.cashSales - session.cashRefunds, `seed=${seed} 現金`);
    assert.equal(s.methods.find(m => m.method === "square")!.amount, session.squareSales, `seed=${seed} Square`);
    assert.equal(s.count, session.salesCount - session.refundCount, `seed=${seed} 件数`);
    assert.equal(s.taxes.reduce((sum, t) => sum + t.amount, 0), s.net, `seed=${seed} 税率別の合計`);
    assert.equal(s.products.reduce((sum, p) => sum + p.amount, 0), s.gross - refunded.reduce((sum, o) => sum + (o.subtotal ?? 0), 0), `seed=${seed} 商品別（割引前）`);
    assert.equal(s.businessDate, "2026-10-19");
  }
});

test("精算レポート：営業日・精算番号・売上・税率別・支払方法別・現金・商品別の順に出し、内訳のない以前の営業は今までどおり", () => {
  const { session, orders, openedAt } = simulateDay(7);
  const paid = orders.filter(o => o.paymentStatus === "paid" || o.paymentStatus === "refunded"), refunded = orders.filter(o => o.paymentStatus === "refunded");
  const base = { ...session, id: "r1", status: "closed" as const, openedAt, openedBy: "u", closedAt: openedAt + 3_600_000 };
  const rows = reportRows({ ...base, closeNumber: 12, summary: summarizeSession(paid, refunded, openedAt) });
  const labels = rows.map(([label]) => label);
  assert.deepEqual(rows.slice(0, 2), [["営業日", "2026-10-19"], ["精算番号", "No.0012"]]);
  const order = ["【売上】", "【税率別】", "【支払方法別】", "【現金】", "【Square】", "【取消】", "【商品別】"].map(l => labels.indexOf(l));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), labels.join(","));
  for (const label of ["総売上（割引前）", "割引", "会計取消（返金）", "純売上（税込）", "会計件数", "点数", "客単価", "理論在高", "過不足"]) assert.ok(labels.includes(label), label);
  assert.equal(closeNumberLabel(3), "No.0003");
  const legacy = reportRows(base).map(([label]) => label);
  assert.ok(!legacy.includes("【売上】") && legacy.includes("売上合計"));
});
