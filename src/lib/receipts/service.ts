import "server-only";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { requireStaff } from "@/lib/staff/service";
import { audit } from "@/lib/audit/service";
import { enqueue, requirePrinter, storeName } from "@/lib/printer/service";
import { MANUAL_RECEIPT_METHODS, manualReceiptReference, manualReceiptSchema, manualTaxes } from "./domain";

/**
 * 金額を入力した領収書を発行する。receipts に記録し（サーバーのみ）、操作ログに残す。売上には入れない。
 * print のときは同じトランザクションでレシートプリンタに印刷予約を作る（印刷しないときは、端末の印刷で画面の領収書を出す）。
 */
export async function issueManualReceipt(uid: string, input: unknown) {
  const { staffToken, to, note, amount10, amount8, method, print, layout } = manualReceiptSchema.parse(input);
  const { db } = firebaseAdmin();
  const ref = db.collection("receipts").doc();
  return db.runTransaction(async tx => {
    if (print) await requirePrinter(tx);
    const staff = await requireStaff(tx, staffToken);
    const now = Date.now(), total = amount10 + amount8, taxes = manualTaxes(amount10, amount8), reference = manualReceiptReference(ref.id);
    tx.create(ref, { to, note, amount10, amount8, total, taxes, method, reference, issuedAt: now, issuedBy: uid, staffId: staff.staffId, staffName: staff.staffName, printed: print });
    if (print) enqueue(tx, { kind: "receipt", data: {
      ...(layout === "landscape" ? { layout: "landscape" as const } : {}),
      storeName: storeName(), registrationNumber: process.env.NEXT_PUBLIC_INVOICE_REGISTRATION_NUMBER ?? "",
      to, note: note || "お品代として", reissue: false, items: [], subtotal: total, discount: 0, discountReason: "", total, taxes, paidAt: now,
      method: MANUAL_RECEIPT_METHODS[method], reference, staffName: staff.staffName,
    } });
    audit(tx, "order.receipt-manual", { uid, ...staff, target: { type: "receipt", id: ref.id, label: reference }, details: { amount: total, amount10, amount8, to, note, method, printer: print, layout } });
    return { ok: true, id: ref.id, reference, issuedAt: now, printing: print };
  });
}
