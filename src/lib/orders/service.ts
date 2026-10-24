import "server-only";
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { requireOpenSession } from "@/lib/register/service";
import { requireStaff, staffCodeOf } from "@/lib/staff/service";
import { requirePermission } from "@/lib/permissions/service";
import { audit } from "@/lib/audit/service";
import { readCoupon, releaseCoupon } from "@/lib/coupons/service";
import { enqueue, prepareTicket, requirePrinter } from "@/lib/printer/service";
import { prepareLottery, lotteryRoll } from "@/lib/lottery/service";
import { prepareCampaignCoupon } from "@/lib/coupons/campaign-service";
import { ticketQr } from "@/lib/devices/domain";
import { addWaitSample, removeWaitSample, type WaitSample } from "@/lib/wait/domain";
import { assertAction, businessDate, callNumber, cartSchema, initialKitchenState, priceCart } from "./domain";
import { discountAmount, orderAmounts, rateOf, subtotalOf, taxBreakdown } from "./tax";
import { readStoreSettings } from "@/lib/store/service";
import type { Order, Product } from "@/types/order";

export async function createOrder(uid: string, input: unknown) {
  const cart = cartSchema.parse(input);
  const { db } = firebaseAdmin();
  const id = createHash("sha256").update(`${uid}:${cart.requestId}`).digest("hex");
  const ref = db.collection("orders").doc(id);
  const date = businessDate(new Date());
  const roll = lotteryRoll();
  return db.runTransaction(async tx => {
    const existing = await tx.get(ref);
    if (existing.exists) return { id, callNumber: existing.get("callNumber"), kitchenStatus: existing.get("kitchenStatus"), lottery: existing.get("lottery") ?? null, couponCount: existing.get("campaignCoupons")?.length ?? (existing.get("campaignCoupon") ? 1 : 0), printing: !!existing.get("ticketPrintJobId"), printJobId: existing.get("ticketPrintJobId") ?? null };
    const session = await requireOpenSession(tx, "ただいま準備中です。注文の受付開始までお待ちください。");
    // 呼出番号は営業（レジ開け〜精算）ごとに A-01 から振る。日付で区切ると、前の営業の未完了注文と番号が重なるため。
    const counter = db.collection("callCounters").doc(session.id);
    const counterDoc = await tx.get(counter);
    const productDocs = await tx.getAll(...[...new Set(cart.items.map(i => i.productId))].map(id => db.collection("products").doc(id)));
    // 番号札を印刷するときは、待ち時間の目安を出すための読み取りをここ（書き込みより前）で済ませる。
    const printTicket = await prepareTicket(tx);
    // 購入時のクーポン発券（条件を満たし、番号札を印刷するときだけ、番号札に続けて印刷する）。
    const campaign = await prepareCampaignCoupon(tx);
    const lottery = await prepareLottery(tx, roll);
    // 内税・外税は店舗情報の設定で決め、注文に残す（あとで切り替えても、この注文の金額は変わらない）。
    const { taxMode } = await readStoreSettings(tx);
    const products = productDocs.map(d => ({ ...d.data(), id: d.id }) as Product);
    let items;
    try { items = priceCart(cart.items, products); }
    catch (e) { throw new HttpError(409, (e as Error).message); }
    const sequence = (counterDoc.get("lastNumber") ?? 0) + 1;
    const now = Date.now();
    const order: Omit<Order, "id"> = {
      callNumber: callNumber(sequence), businessDate: date, items,
      totalAmount: orderAmounts(items, 0, taxMode).total,
      // 外税の注文は、税抜の小計（品目の合計）を残す（内税は合計と同じなので、今までどおり持たない）。
      ...(taxMode === "exclusive" ? { taxMode, subtotal: orderAmounts(items, 0, taxMode).subtotal } : {}),
      ...initialKitchenState(products, now), paymentStatus: "unpaid", paymentMethod: null,
      fulfillmentStatus: "pending", createdAt: now,
      paidAt: null, completedAt: null, activeAttemptId: null,
    };
    tx.set(counter, { lastNumber: sequence });
    // 残数を登録している商品だけ減らす。読み取った値から計算するので、同時注文でも負にならない。
    productDocs.forEach((doc, index) => {
      const stock = doc.get("stock");
      if (typeof stock === "number") tx.update(doc.ref, { stock: stock - cart.items.filter(item => item.productId === doc.id).reduce((sum, item) => sum + item.quantity, 0) });
    });
    const coupons = printTicket.print ? campaign.issue({ id, callNumber: order.callNumber, items: cart.items, total: order.totalAmount, uid }) : [];
    const win = printTicket.print ? lottery.issue({ id, uid, callNumber: order.callNumber }) : null;
    tx.create(ref, { ...order, lottery: win, sessionId: session.id, createdBy: uid, ...(coupons.length ? { campaignCoupon: coupons[0].code, campaignCoupons: coupons.map(coupon => coupon.code) } : {}) });
    const printJobId = printTicket.print?.({ callNumber: order.callNumber, createdAt: order.createdAt, ready: order.kitchenStatus === "ready", items: items.map(i => ({ name: i.name, quantity: i.quantity, price: i.price })), total: order.totalAmount, reference: id.slice(0, 10), taxes: taxBreakdown(items, 0, taxMode), ...(taxMode === "exclusive" ? { exclusive: true, subtotal: orderAmounts(items, 0, taxMode).subtotal } : {}) }, id) ?? null;
    if (printJobId) tx.update(ref, { ticketPrintJobId: printJobId });
    // monitorはordersを読めないので状態を写す。調理なしだけなら最初から「お呼び出し中」。
    tx.set(db.collection("calls").doc(id), { callNumber: order.callNumber, status: order.kitchenStatus, queuedAt: order.createdAt, readyAt: order.readyAt });
    return { id, lottery: win, couponCount: coupons.length, callNumber: order.callNumber, kitchenStatus: order.kitchenStatus, printing: Boolean(printTicket.print), printJobId, printProblem: printTicket.problem, ...(coupons.length ? { coupon: coupons.map(coupon => coupon.label).join("・"), coupons: coupons.map(coupon => coupon.label) } : {}) };
  });
}

export async function transition(id: string, action: "ready" | "undo-ready" | "cancel" | "cash-payment" | "complete" | "refund", uid: string, details: { reason?: string; readyAt?: number; staffToken?: string; received?: number } = {}) {
  const { db } = firebaseAdmin();
  const ref = db.collection("orders").doc(id);
  return db.runTransaction(async tx => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new HttpError(404, "注文が見つかりません。");
    const order = doc.data() as Order;
    // Replayed requests are harmless, including network retries after a successful write.
    if (action === "cancel" && order.fulfillmentStatus === "cancelled") return { ok: true };
    if (action === "ready" && order.kitchenStatus === "ready" ||
        action === "complete" && order.fulfillmentStatus === "completed" ||
        action === "cash-payment" && order.paymentStatus === "paid" && order.paymentMethod === "cash" ||
        action === "refund" && order.paymentStatus === "refunded") return { ok: true };
    if (action === "refund") {
      // 受け渡し後の返品も扱うため、assertAction の受け渡し済みチェックは通さない。
      if (order.paymentStatus !== "paid" || order.paymentMethod !== "cash") throw new HttpError(409, "取り消せるのは現金で会計済みの注文だけです。Square決済の取消はSquare側で行ってください。");
      if (!details.reason?.trim()) throw new HttpError(400, "取消理由を入力してください。");
      const session = await requireOpenSession(tx, "返金はドロアの現金から行うため、レジ開け後に取り消してください。");
      const staff = await requirePermission(tx, details.staffToken, "orderRefund");
      const now = Date.now();
      // 返品された商品は再販売しないため、残数は戻さない。
      tx.update(ref, { paymentStatus: "refunded", fulfillmentStatus: "cancelled", refundedAt: now, refundedBy: uid, refundReason: details.reason.trim(), refundSessionId: session.id, refundStaffName: staff.staffName, cancelledAt: now, cancelledBy: uid, cancelStaffName: staff.staffName, cancelReason: `会計取消：${details.reason.trim()}` });
      tx.update(session, { cashRefunds: FieldValue.increment(order.totalAmount), refundCount: FieldValue.increment(1) });
      tx.create(session.collection("events").doc(`refund-${id}`), { type: "refund", amount: order.totalAmount, reason: details.reason.trim(), orderId: id, callNumber: order.callNumber, createdAt: now, createdBy: uid, ...staff });
      audit(tx, "order.refund", { uid, ...staff, target: { type: "order", id, label: order.callNumber }, details: { amount: order.totalAmount, reason: details.reason.trim() } });
      tx.delete(db.collection("calls").doc(id));
      return { ok: true };
    }
    try { assertAction(order, action); } catch (e) { throw new HttpError(409, (e as Error).message); }
    const session = action === "cash-payment" ? await requireOpenSession(tx) : null;
    const staff = action === "cash-payment" || action === "cancel" ? await requireStaff(tx, details.staffToken) : null;
    // 未会計のキャンセルは商品を作らずに終わるので、残数を戻す。
    const productDocs = action === "cancel" ? await tx.getAll(...order.items.map(i => db.collection("products").doc(i.productId))) : [];
    // 未会計の取消（void）は、いまの営業の精算レポートに件数・金額を残す。
    // クーポンを使った未会計の注文をキャンセルしたら、券を未使用に戻す。
    const coupon = action === "cancel" ? await readCoupon(tx, order.couponCode) : null;
    const giftCoupons = action === "cancel" && order.giftCouponCodes?.length ? await tx.getAll(...order.giftCouponCodes.map(code => db.collection("coupons").doc(code))) : [];
    const voidSession = action === "cancel" ? (await tx.get(db.collection("registerState").doc("current"))).get("sessionId") as string | null | undefined : null;
    const waitRef = db.collection("waitStats").doc("current");
    const samples = action === "ready" || action === "undo-ready" ? ((await tx.get(waitRef)).get("samples") ?? []) as WaitSample[] : [];
    const now = Date.now();
    if (action === "cancel") {
      if (!details.reason?.trim()) throw new HttpError(400, "キャンセル理由を入力してください。");
      tx.update(ref, { fulfillmentStatus: "cancelled", cancelledAt: now, cancelledBy: uid, cancelStaffName: staff!.staffName, cancelReason: details.reason.trim() });
      audit(tx, "order.cancel", { uid, ...staff!, target: { type: "order", id, label: order.callNumber }, details: { amount: order.totalAmount, reason: details.reason!.trim() } });
      productDocs.forEach((doc, index) => { if (typeof doc.get("stock") === "number") tx.update(doc.ref, { stock: FieldValue.increment(order.items[index].quantity) }); });
      if (voidSession) tx.update(db.collection("registerSessions").doc(voidSession), { voidCount: FieldValue.increment(1), voidAmount: FieldValue.increment(order.totalAmount) });
      releaseCoupon(tx, coupon, id);
      giftCoupons.forEach(coupon => releaseCoupon(tx, coupon, id));
      tx.delete(db.collection("calls").doc(id));
    } else if (action === "undo-ready") {
      if (order.kitchenStatus === "queued") return { ok: true };
      if (details.readyAt !== order.readyAt) throw new HttpError(409, "調理状態が変更されています。最新の注文を確認してください。");
      tx.update(ref, { kitchenStatus: "queued", readyAt: null, readyUndoneAt: now, readyUndoneBy: uid });
      audit(tx, "order.undo-ready", { uid, target: { type: "order", id, label: order.callNumber } });
      tx.set(waitRef, { samples: removeWaitSample(samples, id) });
      // 消さずに「調理中」へ戻す。set なので、この変更より前に作られた注文の呼出データも補われる。
      tx.set(db.collection("calls").doc(id), { callNumber: order.callNumber, status: "queued", queuedAt: order.createdAt, readyAt: null });
    } else if (action === "ready") {
      tx.update(ref, { kitchenStatus: "ready", readyAt: now, readyBy: uid });
      tx.set(waitRef, { samples: addWaitSample(samples, { orderId: id, readyAt: now, duration: now - order.createdAt }) });
      tx.set(db.collection("calls").doc(id), { callNumber: order.callNumber, status: "ready", queuedAt: order.createdAt, readyAt: now });
    } else if (action === "cash-payment") {
      // 受け取った金額はレシートのお預かり・お釣りに使う。足りない額では会計しない（画面でも止めている）。
      if (details.received !== undefined && details.received < order.totalAmount) throw new HttpError(400, "お預かりがお会計金額より少ないため、会計できません。");
      tx.update(ref, { paymentStatus: "paid", paymentMethod: "cash", paidAt: now, paidBy: uid, paidSessionId: session!.id, paidStaffId: staff!.staffId, paidStaffName: staff!.staffName, ...(details.received !== undefined ? { cashReceived: details.received } : {}) });
      tx.update(session!, { cashSales: FieldValue.increment(order.totalAmount), salesCount: FieldValue.increment(1) });
      audit(tx, "payment.cash", { uid, ...staff!, target: { type: "order", id, label: order.callNumber }, details: { amount: order.totalAmount } });
    } else {
      tx.update(ref, { fulfillmentStatus: "completed", completedAt: now, completedBy: uid });
      tx.delete(db.collection("calls").doc(id));
    }
    return { ok: true };
  });
}

/**
 * 未会計の注文に割引を設定する（0円で解除）。割引前の合計を subtotal に残し、totalAmount を割引後にする。
 * Square決済を始めた注文は金額を変えられない（決済額とずれるため）。
 */
export async function applyDiscount(id: string, uid: string, input: { type: "amount" | "percent"; value: number; reason: string; staffToken: string }) {
  const { db } = firebaseAdmin();
  const ref = db.collection("orders").doc(id);
  return db.runTransaction(async tx => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new HttpError(404, "注文が見つかりません。");
    const order = doc.data() as Order;
    if (order.fulfillmentStatus !== "pending" || order.paymentStatus !== "unpaid") throw new HttpError(409, "割引は未会計の注文だけに設定できます。");
    const staff = await requireStaff(tx, input.staffToken);
    // クーポンの割引を変えた・外したときは、券を未使用に戻す。
    const coupon = await readCoupon(tx, order.couponCode);
    const subtotal = order.subtotal ?? subtotalOf(order.items);
    const amount = discountAmount(subtotal, input);
    // 外税の注文は、割引後の税抜の額に消費税を足し直して合計にする。
    const total = (discount: number) => orderAmounts(order.items, discount, order.taxMode).total;
    if (amount > 0 && !input.reason.trim()) throw new HttpError(400, "割引の理由を入力してください。");
    if (amount >= subtotal) throw new HttpError(400, "割引後の金額が0円になる割引はできません。");
    // 手入力の割引は注文全体にかける（クーポンで付けた対象外の印は外す）。
    const items = order.items.map(({ discountExcluded: _, ...item }) => item);
    tx.update(ref, amount > 0
      ? { items, subtotal, discountAmount: amount, discountReason: input.reason.trim(), discountStaffName: staff.staffName, discountedAt: Date.now(), discountedBy: uid, totalAmount: total(amount), couponCode: null }
      : { items, subtotal, discountAmount: 0, discountReason: "", discountStaffName: staff.staffName, discountedAt: Date.now(), discountedBy: uid, totalAmount: total(0), couponCode: null });
    releaseCoupon(tx, coupon, id);
    audit(tx, "order.discount", { uid, ...staff, target: { type: "order", id, label: order.callNumber }, details: { subtotal, discount: amount, total: total(amount), reason: input.reason.trim() } });
    return { ok: true, totalAmount: total(amount) };
  });
}

/** 領収書の発行を記録する。2回目以降は再発行として印字できるよう、回数を返す。 */
/**
 * 領収書の発行を記録する。print のときは同じトランザクションでレシートプリンタに印刷予約を作る
 * （印刷しないときは、端末の印刷で画面の領収書を出す）。
 */
export async function issueReceipt(id: string, uid: string, input: { staffToken: string; print?: boolean; to?: string; note?: string; layout?: "roll" | "landscape" }) {
  const { db } = firebaseAdmin();
  const ref = db.collection("orders").doc(id);
  return db.runTransaction(async tx => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new HttpError(404, "注文が見つかりません。");
    if (doc.get("paymentStatus") !== "paid") throw new HttpError(409, "領収書は会計済みの注文だけに発行できます。");
    if (input.print) await requirePrinter(tx);
    const staff = await requireStaff(tx, input.staffToken);
    // 紙に印字する担当は、会計した担当者の ID（名前は出さない）。
    const staffCode = await staffCodeOf(tx, doc.get("paidStaffId"));
    const count = (doc.get("receiptCount") ?? 0) + 1;
    const order = { ...doc.data(), id } as Order;
    tx.update(ref, { receiptCount: count, receiptIssuedAt: Date.now(), receiptIssuedBy: uid, receiptStaffName: staff.staffName });
    if (input.print) {
      const discount = order.discountAmount ?? 0;
      enqueue(tx, { kind: "receipt", data: {
        ...(input.layout === "landscape" ? { layout: "landscape" as const } : {}),
        to: input.to?.trim() ?? "", note: input.note?.trim() || "お品代として", reissue: count > 1,
        items: order.items.map(i => ({ name: i.name, quantity: i.quantity, amount: i.price * i.quantity, reduced: rateOf(i) === 8 })),
        subtotal: order.subtotal ?? subtotalOf(order.items), discount, discountReason: order.discountReason ?? "", total: order.totalAmount,
        taxes: taxBreakdown(order.items, discount, order.taxMode), exclusive: order.taxMode === "exclusive", paidAt: order.paidAt ?? order.createdAt,
        method: order.paymentMethod === "cash" ? "現金" : order.paymentMethod === "square" ? "カード等（Square）" : "",
        reference: `${order.callNumber}／${id.slice(0, 10)}`, staffCode,
      } }, id, count > 1);
    }
    audit(tx, "order.receipt", { uid, ...staff, target: { type: "order", id, label: doc.get("callNumber") }, details: { count, amount: doc.get("totalAmount"), reissue: count > 1, printer: Boolean(input.print) } });
    return { ok: true, count, printing: Boolean(input.print) };
  });
}

/** 注文から、レシート・領収書に載せる品目・金額・税・お支払い方法を作る。 */
function paperOf(order: Order, id: string, staffCode: string) {
  const discount = order.discountAmount ?? 0;
  return {
    items: order.items.map(i => ({ name: i.name, quantity: i.quantity, amount: i.price * i.quantity, reduced: rateOf(i) === 8 })),
    subtotal: order.subtotal ?? subtotalOf(order.items), discount, discountReason: order.discountReason ?? "", total: order.totalAmount,
    taxes: taxBreakdown(order.items, discount, order.taxMode), exclusive: order.taxMode === "exclusive", paidAt: order.paidAt ?? order.createdAt,
    method: order.paymentMethod === "cash" ? "現金" : order.paymentMethod === "square" ? "カード等（Square）" : "",
    reference: `${order.callNumber}／${id.slice(0, 10)}`, staffCode,
  };
}

/**
 * レシート（お買上げ明細）を出す。print のときは同じトランザクションでレシートプリンタに予約し、そうでなければ回数だけ記録する
 * （端末の印刷で画面のレシートを出す）。2回目以降は再発行と印字する。担当者を確かめ、操作ログに残す。
 */
export async function issueSaleReceipt(id: string, uid: string, input: { staffToken: string; print?: boolean }) {
  const { db } = firebaseAdmin();
  const ref = db.collection("orders").doc(id);
  return db.runTransaction(async tx => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new HttpError(404, "注文が見つかりません。");
    if (doc.get("paymentStatus") !== "paid") throw new HttpError(409, "レシートは会計済みの注文だけに出せます。");
    if (input.print) await requirePrinter(tx);
    const staff = await requireStaff(tx, input.staffToken);
    const order = { ...doc.data(), id } as Order;
    const staffCode = await staffCodeOf(tx, order.paidStaffId);
    const count = (order.saleReceiptCount ?? 0) + 1;
    tx.update(ref, { saleReceiptCount: count });
    if (input.print) enqueue(tx, { kind: "sale", data: { ...paperOf(order, id, staffCode), reissue: count > 1, ...(order.paymentMethod === "cash" && typeof order.cashReceived === "number" ? { received: order.cashReceived } : {}) } }, id, count > 1);
    audit(tx, "order.sale-receipt", { uid, ...staff, target: { type: "order", id, label: order.callNumber }, details: { count, amount: order.totalAmount, reissue: count > 1, printer: Boolean(input.print) } });
    return { ok: true, count, printing: Boolean(input.print) };
  });
}

/** 番号札の再印刷（紙詰まり・用紙切れのあとなど）。担当者を記録し、操作ログに残す。 */
export async function reprintTicket(id: string, uid: string, staffToken: string) {
  const { db } = firebaseAdmin();
  const ref = db.collection("orders").doc(id);
  return db.runTransaction(async tx => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new HttpError(404, "注文が見つかりません。");
    await requirePrinter(tx);
    const staff = await requireStaff(tx, staffToken);
    const order = doc.data() as Order;
    const printJobId = enqueue(tx, { kind: "ticket", data: { callNumber: order.callNumber, createdAt: order.createdAt, ready: order.kitchenStatus === "ready", items: order.items.map(i => ({ name: i.name, quantity: i.quantity, price: i.price })), total: order.totalAmount, discount: order.discountAmount ?? 0, reference: id.slice(0, 10), taxes: taxBreakdown(order.items, order.discountAmount ?? 0, order.taxMode), ...(order.taxMode === "exclusive" ? { exclusive: true, subtotal: order.subtotal ?? subtotalOf(order.items) } : {}), waitMinutes: null, qr: ticketQr(id, process.env.APP_ORIGIN, order.callNumber) } }, id, true);
    audit(tx, "order.ticket-reprint", { uid, ...staff, target: { type: "order", id, label: order.callNumber } });
    return { ok: true, printJobId };
  });
}
