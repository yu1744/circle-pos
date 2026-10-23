import { z } from "zod";
import { api, authorize, body, HttpError } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { idSchema } from "@/lib/orders/domain";
import { nextStock, stockChangeSchema } from "@/lib/products/domain";
import { staffTokenSchema } from "@/lib/staff/domain";
import { requirePermission } from "@/lib/permissions/service";
import { audit } from "@/lib/audit/service";

export const runtime = "nodejs";
const inputSchema = z.object({ staffToken: staffTokenSchema, change: stockChangeSchema }).strict();
/**
 * 残数だけを変える（入荷で足す・数え直して直す・制限なしにする）。今の残数をトランザクションで読んでから足し引きするので、
 * 同時に入った注文で減った分を上書きしない。商品の版（revision）は変えない（編集中の画面を邪魔しない）。担当者を記録し、操作ログに残す。
 */
export async function POST(request: Request, context: { params: Promise<{ productId: string }> }) {
  return api(async () => {
    const user = await authorize(request, ["cashier"]);
    const { productId } = await context.params;
    idSchema.parse(productId);
    const { staffToken, change } = inputSchema.parse(await body(request));
    const { db } = firebaseAdmin();
    const ref = db.collection("products").doc(productId);
    return db.runTransaction(async tx => {
      const doc = await tx.get(ref);
      const staff = await requirePermission(tx, staffToken, "menuStock");
      if (!doc.exists) throw new HttpError(404, "商品が見つかりません。");
      const before = doc.get("stock") as number | null | undefined;
      let stock: number | null;
      try { stock = nextStock(before, change); } catch (e) { throw new HttpError(409, (e as Error).message); }
      if (stock === (before ?? null)) return { ok: true, stock };
      tx.update(ref, { stock, updatedAt: Date.now(), updatedBy: user.uid });
      const label = (value: number | null | undefined) => typeof value === "number" ? String(value) : "制限なし";
      audit(tx, "product.stock", { uid: user.uid, ...staff, target: { type: "product", id: productId, label: doc.get("name") }, details: { stock: `${label(before)} → ${label(stock)}`, ...(change.mode === "add" ? { amount: change.amount } : {}) } });
      return { ok: true, stock };
    });
  });
}
