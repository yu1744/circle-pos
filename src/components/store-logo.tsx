"use client";
import { useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { useStoreLogo } from "@/hooks/use-store";
import { LOGO_MAX_HEIGHT, LOGO_WIDTH, contentBounds, rasterPixels, toRaster, type RasterImage } from "@/lib/printer/raster";
import { post } from "./session";
import { ConfirmDialog } from "./ui";

/** 選んだ画像を、印刷用の白黒の点と、画面のプレビュー用の PNG にする（端末の中だけで変換する）。 */
export async function imageToLogo(file: Blob): Promise<{ raster: RasterImage; preview: string }> {
  const bitmap = await createImageBitmap(file);
  // 大きな写真でも重くならないよう、いったん長い辺 1024px までに縮めてから余白を探す。
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  const work = document.createElement("canvas");
  work.width = Math.max(1, Math.round(bitmap.width * scale)); work.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = work.getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = "#fff"; context.fillRect(0, 0, work.width, work.height);
  context.drawImage(bitmap, 0, 0, work.width, work.height);
  const lightOf = (data: Uint8ClampedArray) => Array.from({ length: data.length / 4 }, (_, i) => 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
  const bounds = contentBounds(lightOf(context.getImageData(0, 0, work.width, work.height).data), work.width, work.height);
  if (!bounds) throw new Error("画像に絵の部分が見つかりません（真っ白な画像です）。");
  // 幅は印字幅の LOGO_WIDTH まで、縦長なら高さの上限に収める。
  const fit = Math.min(LOGO_WIDTH / bounds.width, LOGO_MAX_HEIGHT / bounds.height, 1 / scale);
  const width = Math.max(8, Math.round(bounds.width * fit)), height = Math.max(1, Math.round(bounds.height * fit));
  const small = document.createElement("canvas");
  small.width = width; small.height = height;
  const smallContext = small.getContext("2d", { willReadFrequently: true })!;
  smallContext.fillStyle = "#fff"; smallContext.fillRect(0, 0, width, height);
  smallContext.imageSmoothingQuality = "high";
  smallContext.drawImage(work, bounds.left, bounds.top, bounds.width, bounds.height, 0, 0, width, height);
  const raster = toRaster(lightOf(smallContext.getImageData(0, 0, width, height).data), width, height);
  return { raster, preview: rasterPreview(raster) };
}
/** 印刷する点をそのまま白黒の PNG にする（プレビューは実際に印字される見た目にする）。 */
function rasterPreview(raster: RasterImage) {
  const canvas = document.createElement("canvas");
  canvas.width = raster.width; canvas.height = raster.height;
  const context = canvas.getContext("2d")!, image = context.createImageData(raster.width, raster.height), black = rasterPixels(raster);
  for (let y = 0; y < raster.height; y++) for (let x = 0; x < raster.width; x++) {
    const i = (y * raster.width + x) * 4, value = black(x, y) ? 0 : 255;
    image.data[i] = value; image.data[i + 1] = value; image.data[i + 2] = value; image.data[i + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}

/**
 * 店舗ロゴ。レシートの先頭に印刷する。画像を選ぶと、印字される白黒の見た目でプレビューし、責任者が保存する。
 * onDraft で、保存前のロゴをレシートのプレビューに渡す。
 */
export function StoreLogoPanel({ staffToken, canEdit, reason, onDraft }: { staffToken: string | null; canEdit: boolean; reason: string; onDraft: (preview: string | null) => void }) {
  const logo = useStoreLogo();
  const [draft, setDraft] = useState<{ raster: RasterImage; preview: string } | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [removing, setRemoving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const guard = useRef(false);
  const showDraft = (value: typeof draft) => { setDraft(value); onDraft(value?.preview ?? null); };
  async function pick(file: File | undefined) {
    setError(""); setMessage("");
    if (!file) return;
    if (!file.type.startsWith("image/")) { setError("画像のファイルを選んでください（PNG・JPEG など）。"); return; }
    if (file.size > 10_000_000) { setError("画像が大きすぎます（10MB まで）。"); return; }
    try { showDraft(await imageToLogo(file)); }
    catch (e) { setError((e as Error).message || "画像を読み込めませんでした。"); }
  }
  async function save(value: typeof draft) {
    if (guard.current || !staffToken) return;
    guard.current = true; setBusy(true); setError(""); setMessage("");
    try {
      await post("/api/settings/store-logo", { staffToken, logo: value });
      showDraft(null); setRemoving(false);
      setMessage(value ? "店舗ロゴを保存しました。次に印刷するレシートから使います。" : "店舗ロゴを外しました。レシートの先頭には店名を印字します。");
    } catch (e) { setError((e as Error).message); }
    finally { guard.current = false; setBusy(false); if (input.current) input.current.value = ""; }
  }
  const current = logo.value;
  return <section className="management-panel device-panel logo-panel">
    <h2><ImagePlus size={20}/>店舗ロゴ</h2>
    <p className="device-note">レシートの先頭に印刷します。画像を選ぶと、白黒の点（レシートに印字される見た目）に変えてプレビューします。余白は自動で切り詰め、幅 {LOGO_WIDTH} ドット（約32mm）までに縮めます。</p>
    <div className="logo-images">
      <figure><figcaption>{draft ? "保存前のロゴ" : "いまのロゴ"}</figcaption>
        {draft ? <img src={draft.preview} alt="保存前の店舗ロゴ"/> : current ? <img src={current.preview} alt="いまの店舗ロゴ"/> : <p className="empty">登録されていません（レシートの先頭には店名を印字します）。</p>}
      </figure>
    </div>
    <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="visually-hidden" aria-label="店舗ロゴの画像" onChange={e => void pick(e.target.files?.[0])}/>
    <div className="logo-actions">
      <button type="button" className="secondary" disabled={!canEdit || busy} onClick={() => input.current?.click()}>画像を選ぶ</button>
      {draft && <button type="button" disabled={!canEdit || busy} onClick={() => void save(draft)}>{busy ? "保存しています…" : "このロゴを保存"}</button>}
      {draft && <button type="button" className="secondary" disabled={busy} onClick={() => { showDraft(null); if (input.current) input.current.value = ""; }}>やめる</button>}
      {!draft && current && <button type="button" className="secondary danger" disabled={!canEdit || busy} onClick={() => setRemoving(true)}>ロゴを外す</button>}
    </div>
    {!canEdit && reason && <p className="button-reason">{reason}</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    {message && <p className="success-message" role="status">{message}</p>}
    <ConfirmDialog open={removing} title="店舗ロゴを外しますか？" confirmLabel="外す" compact busy={busy} onCancel={() => setRemoving(false)} onConfirm={() => void save(null)}>
      <p>外すと、レシートの先頭には店名を印字します。あとでもう一度アップロードできます。</p>
    </ConfirmDialog>
  </section>;
}
