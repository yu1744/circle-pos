import "server-only";
import { z } from "zod";
import type { Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { audit } from "@/lib/audit/service";
import { requireStaff } from "@/lib/staff/service";
import { staffTokenSchema } from "@/lib/staff/domain";
import { validLogo, type RasterImage } from "@/lib/printer/raster";

/**
 * 店舗ロゴ（settings/storeLogo）。リポジトリに置かず、責任者が「店舗情報」でアップロードする。
 * 端末で印刷用の白黒の点（raster）にしてから送り、画面のプレビュー用の小さな PNG（preview）と一緒に保存する。
 */
const ref = () => firebaseAdmin().db.collection("settings").doc("storeLogo");
/** 画面のプレビュー用の PNG の上限（data URL の文字数）。白黒の小さな画像なので十分。 */
export const LOGO_PREVIEW_MAX = 200_000;
const logoSchema = z.object({
  raster: z.object({ width: z.number().int(), height: z.number().int(), data: z.string().max(20_000) }).strict().refine(validLogo, "ロゴの形が正しくありません。"),
  preview: z.string().max(LOGO_PREVIEW_MAX).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/, "プレビューの画像が正しくありません。"),
}).strict();
const inputSchema = z.object({ staffToken: staffTokenSchema, logo: logoSchema.nullable() }).strict();

/** 印刷に使う店舗ロゴ（なければ null）。トランザクション内では書き込みより前に呼ぶ。 */
export async function readStoreLogo(tx?: Transaction): Promise<RasterImage | null> {
  const doc = tx ? await tx.get(ref()) : await ref().get();
  const raster = doc.get("raster") as RasterImage | undefined | null;
  return raster && validLogo(raster) ? raster : null;
}

/** 店舗ロゴを保存する（logo が null なら外す）。すべてのレシートに効くので責任者だけができ、操作ログに残す。 */
export async function saveStoreLogo(uid: string, input: unknown) {
  const { staffToken, logo } = inputSchema.parse(input);
  const { db } = firebaseAdmin();
  return db.runTransaction(async tx => {
    const current = await tx.get(ref());
    const staff = await requireStaff(tx, staffToken, { manager: true });
    if (!logo && !current.get("raster")) throw new HttpError(409, "店舗ロゴは登録されていません。");
    const now = Date.now();
    tx.set(ref(), logo ? { ...logo, updatedAt: now, updatedBy: uid, updatedStaffName: staff.staffName } : { raster: null, preview: null, updatedAt: now, updatedBy: uid, updatedStaffName: staff.staffName });
    audit(tx, "settings.store-logo", { uid, ...staff, target: { type: "settings", id: "storeLogo" }, details: logo ? { width: logo.raster.width, height: logo.raster.height } : { removed: true } });
    return { ok: true };
  });
}
