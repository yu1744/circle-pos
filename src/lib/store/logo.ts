import "server-only";
import { z } from "zod";
import type { Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { audit } from "@/lib/audit/service";
import { requirePermission } from "@/lib/permissions/service";
import { staffTokenSchema } from "@/lib/staff/domain";
import { validLogo, type RasterImage } from "@/lib/printer/raster";

/**
 * 店舗ロゴ（settings/storeLogo）。リポジトリに置かず、責任者が「店舗情報」でアップロードする。
 * 端末で印刷用の白黒の点（raster）にしてから送る（幅 256 ドットまでの点だけなので小さい）。画面のプレビューもこの点から描く。
 */
const ref = () => firebaseAdmin().db.collection("settings").doc("storeLogo");
const rasterSchema = z.object({ width: z.number().int(), height: z.number().int(), data: z.string().max(12_000) }).strict().refine(validLogo, "ロゴの形が正しくありません。");
const inputSchema = z.object({ staffToken: staffTokenSchema, raster: rasterSchema.nullable() }).strict();

/** 印刷に使う店舗ロゴ（なければ null）。トランザクション内では書き込みより前に呼ぶ。 */
export async function readStoreLogo(tx?: Transaction): Promise<RasterImage | null> {
  const doc = tx ? await tx.get(ref()) : await ref().get();
  const raster = doc.get("raster") as RasterImage | undefined | null;
  return raster && validLogo(raster) ? raster : null;
}

/** 店舗ロゴを保存する（raster が null なら外す）。すべてのレシートに効くので既定では責任者だけができ（権限タブで切り替えられる）、操作ログに残す。 */
export async function saveStoreLogo(uid: string, input: unknown) {
  const { staffToken, raster } = inputSchema.parse(input);
  const { db } = firebaseAdmin();
  return db.runTransaction(async tx => {
    const current = await tx.get(ref());
    const staff = await requirePermission(tx, staffToken, "storeSettings");
    if (!raster && !current.get("raster")) throw new HttpError(409, "店舗ロゴは登録されていません。");
    tx.set(ref(), { raster, updatedAt: Date.now(), updatedBy: uid, updatedStaffName: staff.staffName });
    audit(tx, "settings.store-logo", { uid, ...staff, target: { type: "settings", id: "storeLogo" }, details: raster ? { width: raster.width, height: raster.height } : { removed: true } });
    return { ok: true };
  });
}
