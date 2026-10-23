import { api, authorize, body, HttpError } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { idSchema } from "@/lib/orders/domain";
import { productSchema } from "@/lib/products/domain";
import { requirePermission } from "@/lib/permissions/service";
import { audit } from "@/lib/audit/service";

export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ productId: string }> }) {
  return api(async () => {
    const user = await authorize(request, ["cashier"]);
    const { productId } = await context.params;
    idSchema.parse(productId);
    // 価格・販売状態の変更は重要な操作なので、担当者を確かめて操作ログに残す。
    const { staffToken, ...raw } = (await body(request)) as { staffToken?: unknown };
    const { stock, stockBase, ...input } = productSchema.parse(raw);
    // 残数は編集画面で変えたときだけ書く。開いている間の注文で減った分を、古い値で上書きしないため。
    const stockChange = stock !== undefined && stock !== stockBase ? { stock } : {};
    const { db } = firebaseAdmin();
    const ref = db.collection("products").doc(productId);
    return db.runTransaction(async tx => {
      const doc = await tx.get(ref);
      const staff = await requirePermission(tx, staffToken, "menuEdit");
      const revision = doc.exists ? doc.get("revision") ?? 0 : 0;
      const values = { ...input, ...stockChange, revision: revision + 1, updatedAt: Date.now(), updatedBy: user.uid };
      // The same save can safely be retried after a lost response.
      if (doc.exists && revision === input.revision + 1 && Object.entries({ ...input, ...stockChange }).every(([key, value]) => key === "revision" || doc.get(key) === value)) return { ok: true };
      if (revision !== input.revision) throw new HttpError(409, "別の端末で変更されています。商品を選び直して最新の内容を確認してください。");
      tx.set(ref, values, { merge: true });
      const changed = Object.entries({ ...input, ...stockChange }).filter(([key, value]) => key !== "revision" && doc.get(key) !== value);
      audit(tx, "product.save", { uid: user.uid, ...staff, target: { type: "product", id: productId, label: input.name }, details: doc.exists ? Object.fromEntries(changed.map(([key, value]) => [key, `${doc.get(key) ?? ""} → ${value ?? ""}`])) : { created: true, price: input.price } });
      return { ok: true };
    });
  });
}
