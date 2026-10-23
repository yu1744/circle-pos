import { api, authorize, body } from "@/lib/http";
import { PRODUCT_IMAGE_REQUEST_MAX } from "@/lib/products/domain";
import { saveProductImage } from "@/lib/products/image";

export const runtime = "nodejs";
/** 商品画像の登録・取り外し（担当者を記録し、操作ログに残す）。画像を送るので、このAPIだけ本文の上限を大きくする。 */
export async function POST(request: Request, context: { params: Promise<{ productId: string }> }) {
  return api(async () => {
    const user = await authorize(request, ["cashier"]);
    const { productId } = await context.params;
    return saveProductImage(user.uid, productId, await body(request, PRODUCT_IMAGE_REQUEST_MAX));
  });
}
