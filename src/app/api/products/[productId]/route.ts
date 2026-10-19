import { api, authorize, body, HttpError } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { idSchema } from "@/lib/orders/domain";
import { productSchema } from "@/lib/products/domain";

export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ productId: string }> }) {
  return api(async () => {
    const user = await authorize(request, ["cashier"]);
    const { productId } = await context.params;
    idSchema.parse(productId);
    const { stock, stockBase, ...input } = productSchema.parse(await body(request));
    // 残数は編集画面で変えたときだけ書く。開いている間の注文で減った分を、古い値で上書きしないため。
    const stockChange = stock !== undefined && stock !== stockBase ? { stock } : {};
    const { db } = firebaseAdmin();
    const ref = db.collection("products").doc(productId);
    return db.runTransaction(async tx => {
      const doc = await tx.get(ref);
      const revision = doc.exists ? doc.get("revision") ?? 0 : 0;
      const values = { ...input, ...stockChange, revision: revision + 1, updatedAt: Date.now(), updatedBy: user.uid };
      // The same save can safely be retried after a lost response.
      if (doc.exists && revision === input.revision + 1 && Object.entries({ ...input, ...stockChange }).every(([key, value]) => key === "revision" || doc.get(key) === value)) return { ok: true };
      if (revision !== input.revision) throw new HttpError(409, "別の端末で変更されています。商品を選び直して最新の内容を確認してください。");
      tx.set(ref, values, { merge: true });
      return { ok: true };
    });
  });
}
