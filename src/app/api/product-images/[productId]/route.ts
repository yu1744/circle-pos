import { readProductImage } from "@/lib/products/image";

export const runtime = "nodejs";
/**
 * 商品画像を配る。商品の写真は注文画面に出す公開の情報なので、ログインなしで読める（お客様用の画面・ブラウザのキャッシュのため）。
 * URL の v が今の版と同じときだけ、変わらないものとして長くキャッシュさせる（画像を替えると URL の v も変わる）。
 */
export async function GET(request: Request, context: { params: Promise<{ productId: string }> }) {
  const { productId } = await context.params;
  let image;
  try { image = await readProductImage(productId); }
  catch { return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } }); }
  if (!image) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const current = new URL(request.url).searchParams.get("v") === String(image.version);
  return new Response(new Uint8Array(image.bytes), { headers: {
    "Content-Type": image.contentType,
    "Content-Length": String(image.bytes.length),
    "Cache-Control": current ? "public, max-age=31536000, immutable" : "no-cache",
    // 画像として表示するだけにする（直接開かれても、中身をページとして動かさない）。
    "Content-Security-Policy": "default-src 'none'; sandbox",
  } });
}
