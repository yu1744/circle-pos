"use client";
import { Toast } from "./toast";
import { useRef, useState } from "react";
import { ImageOff, ImagePlus } from "lucide-react";
import { PRODUCT_IMAGE_MAX_BYTES, PRODUCT_IMAGE_STEPS, fitSize, type ProductImageType } from "@/lib/products/domain";
import { post } from "./session";
import { ConfirmDialog } from "./ui";
import styles from "./product-image.module.css";

/** 選べる元の画像の大きさの上限。スマホで撮った写真も選べるようにし、縮めるのは端末の中で行う。 */
const SOURCE_MAX_BYTES = 30_000_000;
const encode = (canvas: HTMLCanvasElement, type: ProductImageType, quality: number) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));
const toBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
  reader.onerror = () => reject(new Error("画像を読み込めませんでした。"));
  reader.readAsDataURL(blob);
});
export type CompressedImage = { contentType: ProductImageType; data: string; bytes: number; width: number; height: number };

/**
 * 選んだ画像を、商品カード用に端末の中で縮める。長い辺を 640px までにして WebP（変換できないブラウザでは JPEG）にし、
 * 上限（PRODUCT_IMAGE_MAX_BYTES）を超えるときは、画質・大きさを順に下げて収まるまで作り直す（大きすぎる画像も自動で圧縮する）。
 */
export async function compressProductImage(file: Blob): Promise<CompressedImage> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch { throw new Error("画像を読み込めませんでした。JPEG・PNG・WebP の画像を選んでください。"); }
  try {
    const canvas = document.createElement("canvas");
    let type: ProductImageType = "image/webp";
    const draw = (width: number, height: number) => {
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d")!;
      // JPEG は透明を持てず黒くなるので、白で塗ってから描く。
      if (type === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, width, height); }
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, width, height);
    };
    for (const step of PRODUCT_IMAGE_STEPS) {
      const { width, height } = fitSize(bitmap.width, bitmap.height, step.size);
      draw(width, height);
      let blob = await encode(canvas, type, step.quality);
      // WebP にできないブラウザは PNG を返す。以後は JPEG で作る。
      if (type === "image/webp" && blob?.type !== "image/webp") { type = "image/jpeg"; draw(width, height); blob = await encode(canvas, type, step.quality); }
      if (blob && blob.type === type && blob.size <= PRODUCT_IMAGE_MAX_BYTES) return { contentType: type, data: await toBase64(blob), bytes: blob.size, width, height };
    }
    throw new Error("画像を小さくできませんでした。別の画像を選んでください。");
  } finally { bitmap.close(); }
}

/**
 * 商品画像。「画像を選ぶ」で端末の中で縮めてからそのまま保存し、「画像を外す」で外す。どちらも担当者を記録し、操作ログに残す。
 * 画像の保存で商品の版（revision）が進むので、onChanged で編集画面に新しい imageUrl・revision を渡す（書きかけの入力はそのまま）。
 * まだ保存していない新しい商品には付けられない（商品が決まってから付ける）。
 */
export function ProductImage({ productId, imageUrl, revision, saved, staffToken, enabled, onChanged }: {
  productId: string; imageUrl: string; revision: number; saved: boolean; staffToken: string | null; enabled: boolean;
  onChanged: (value: { imageUrl: string; revision: number }) => void;
}) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [removing, setRemoving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const guard = useRef(false);
  async function send(image: CompressedImage | null) {
    if (guard.current || !staffToken) return;
    guard.current = true; setBusy(true); setError(""); setMessage("");
    try {
      const result = await post<{ imageUrl: string; revision: number }>(`/api/products/${productId}/image`, { staffToken, revision, image: image && { contentType: image.contentType, data: image.data } });
      onChanged({ imageUrl: result.imageUrl, revision: result.revision }); setRemoving(false);
      setMessage(image ? `画像を保存しました（${image.width}×${image.height}・${Math.ceil(image.bytes / 1000)}KB）。注文画面に反映されます。` : "画像を外しました。");
    } catch (e) { setError((e as Error).message); }
    finally { guard.current = false; setBusy(false); }
  }
  async function pick(file: File | undefined) {
    setError(""); setMessage("");
    if (input.current) input.current.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) { setError("画像のファイルを選んでください（JPEG・PNG・WebP など）。"); return; }
    if (file.size > SOURCE_MAX_BYTES) { setError("画像が大きすぎます（30MB まで）。"); return; }
    setBusy(true);
    let image: CompressedImage;
    try { image = await compressProductImage(file); }
    catch (e) { setError((e as Error).message || "画像を読み込めませんでした。"); setBusy(false); return; }
    setBusy(false);
    await send(image);
  }
  if (!saved) return <div className={styles.panel}><span className={styles.label}>商品画像</span><p className={styles.note}>画像は、商品を保存したあとに追加できます。保存してから一覧でこの商品を選び直してください。</p></div>;
  const ready = enabled && !!staffToken && !busy;
  return <div className={styles.panel}>
    <span className={styles.label}>商品画像</span>
    <div className={styles.body}>
      <figure className={styles.preview}>{imageUrl ? <img src={imageUrl} alt="いまの商品画像" referrerPolicy="no-referrer"/> : <span className={styles.empty}><ImageOff size={22}/>画像なし</span>}</figure>
      <div className={styles.actions}>
        <input ref={input} type="file" accept="image/*" className="visually-hidden" aria-label="商品画像のファイル" tabIndex={-1} onChange={e => void pick(e.target.files?.[0])}/>
        <button type="button" className="secondary" disabled={!ready} onClick={() => input.current?.click()}><ImagePlus size={18}/>{busy ? "画像を保存しています…" : "画像を選ぶ"}</button>
        {imageUrl && <button type="button" className="secondary danger" disabled={!ready} onClick={() => setRemoving(true)}>画像を外す</button>}
        <p className={styles.note}>選んだ画像は、この端末で長い辺 640px までに縮めて保存します。大きな写真も自動で圧縮します。</p>
      </div>
    </div>
    {!staffToken && <p className="button-reason">担当者を設定すると、画像を変えられます。</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    {message && <Toast key={message} tone="success" onClose={() => setMessage("")} autoHide={6000}>{message}</Toast>}
    <ConfirmDialog open={removing} title="商品画像を外しますか？" confirmLabel="外す" compact busy={busy} onCancel={() => setRemoving(false)} onConfirm={() => void send(null)}>
      <p>注文画面の商品カードから画像がなくなります。あとでもう一度選べます。</p>
    </ConfirmDialog>
  </div>;
}
