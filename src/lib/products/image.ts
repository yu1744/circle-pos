import "server-only";
import { z } from "zod";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { audit } from "@/lib/audit/service";
import { requirePermission } from "@/lib/permissions/service";
import { staffTokenSchema } from "@/lib/staff/domain";
import { idSchema } from "@/lib/orders/domain";
import { productImageSchema, productImageUrl, type ProductImageType } from "./domain";

/**
 * 商品画像（productImages/{商品ID}）。Firebase Storage を使わず、端末で縮めた画像を base64 で Firestore に置く。
 * サーバーだけが読み書きし（ルールでは拒否）、`/api/product-images/{商品ID}` で配る。
 * 商品の imageUrl には版（保存した時刻）付きのURLを入れるので、画像を替えるとURLも変わり、古い画像のキャッシュを見せない。
 */
const refs = () => {
  const { db } = firebaseAdmin();
  return { db, product: (id: string) => db.collection("products").doc(id), image: (id: string) => db.collection("productImages").doc(id) };
};
/** revision は編集画面を開いたときの商品の版。ほかの端末で変わっていたら断る（その変更を、あとで古い編集画面の保存で戻さないため）。 */
const inputSchema = z.object({ staffToken: staffTokenSchema, revision: z.number().int().min(0), image: productImageSchema.nullable() }).strict();

/** 商品画像を保存する（image が null なら外す）。商品の版を進め、操作ログに残す。返す imageUrl・revision で編集画面を最新にする。 */
export async function saveProductImage(uid: string, productId: string, input: unknown) {
  idSchema.parse(productId);
  const { staffToken, revision, image } = inputSchema.parse(input);
  const { db, product, image: imageRef } = refs();
  return db.runTransaction(async tx => {
    const doc = await tx.get(product(productId));
    const staff = await requirePermission(tx, staffToken, "menuEdit");
    if (!doc.exists) throw new HttpError(404, "商品が見つかりません。画像は商品を保存してから追加してください。");
    const current = doc.get("revision") ?? 0;
    if (current !== revision) throw new HttpError(409, "別の端末で変更されています。商品を選び直して最新の内容を確認してください。");
    if (!image && !doc.get("imageUrl")) throw new HttpError(409, "この商品には画像がありません。");
    const now = Date.now();
    const imageUrl = image ? productImageUrl(productId, now) : "";
    if (image) tx.set(imageRef(productId), { data: image.data, contentType: image.contentType, version: now, updatedAt: now, updatedBy: uid });
    else tx.delete(imageRef(productId));
    tx.update(product(productId), { imageUrl, revision: current + 1, updatedAt: now, updatedBy: uid });
    const size = image ? Math.floor(image.data.length * 3 / 4) - (image.data.match(/=*$/)?.[0].length ?? 0) : 0;
    audit(tx, "product.image", { uid, ...staff, target: { type: "product", id: productId, label: doc.get("name") }, details: image ? { contentType: image.contentType, bytes: size } : { removed: true } });
    return { ok: true, imageUrl, revision: current + 1 };
  });
}

/** 配る画像。見つからなければ null。version は保存した時刻（URL の v と同じなら、その版の画像）。 */
export async function readProductImage(productId: string): Promise<{ bytes: Buffer; contentType: ProductImageType; version: number } | null> {
  if (!idSchema.safeParse(productId).success) return null;
  const doc = await refs().image(productId).get();
  const data = doc.get("data"), contentType = doc.get("contentType"), version = doc.get("version");
  if (typeof data !== "string" || (contentType !== "image/webp" && contentType !== "image/jpeg")) return null;
  return { bytes: Buffer.from(data, "base64"), contentType, version: typeof version === "number" ? version : 0 };
}
