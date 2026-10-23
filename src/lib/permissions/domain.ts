import { z } from "zod";
import { staffTokenSchema } from "@/lib/staff/domain";

/**
 * 権限（settings/permissions に置く）。操作ごとに「責任者だけ」か「担当者ならだれでも」かを責任者が切り替える。
 * 正はサーバー：操作の API が同じトランザクションでこの設定を読み、requireStaff に責任者が要るかを渡す（requirePermission）。
 * 画面のボタンの可否は同じ設定から作る見た目だけで、守りはサーバーにある。
 *
 * manager … 責任者だけ。staff … 担当者ならだれでも（担当者の切り替えは必要。担当者なしではどの操作もできない）。
 * 設定がない・知らない値のときは default（この権限タブを作る前と同じ動き）に戻す。
 */
export type PermissionLevel = "manager" | "staff";
export const PERMISSION_LEVEL_LABEL: Record<PermissionLevel, string> = { manager: "責任者だけ", staff: "担当者ならだれでも" };

/** 切り替えられる操作。並びは画面のタブの順（営業 → 商品・販促 → 管理 → 設定）。 */
export const PERMISSIONS = [
  { key: "orderRefund", label: "会計の取消（現金返金）", screen: "受付・会計", default: "manager", text: "会計済みの注文を取り消し、ドロアから現金を返す。" },
  { key: "registerMovement", label: "入金・出金の記録", screen: "レジ点検・精算", default: "manager", text: "両替・釣銭の補充など、売上以外の現金の出し入れを記録する。" },
  { key: "registerClose", label: "精算（レジ締め）・未会計のまとめて取消", screen: "レジ点検・精算", default: "manager", text: "営業を締める。精算・レジ開けの前に残った未会計の注文をまとめて取り消す。" },
  { key: "menuEdit", label: "商品の追加・編集・売り切れ", screen: "メニュー管理", default: "staff", text: "商品名・価格・セール価格・カテゴリ・販売状態・商品画像を変える。" },
  { key: "menuStock", label: "残数の変更", screen: "メニュー管理", default: "staff", text: "入荷で足す・数え直して直す・制限なしにする。" },
  { key: "couponIssue", label: "クーポンの発行", screen: "クーポン", default: "manager", text: "割引クーポンを発行して印刷する。" },
  { key: "couponCampaign", label: "購入時の発券の設定", screen: "クーポン", default: "manager", text: "条件を満たした注文に自動で発券するクーポンの条件・上限枚数を変える。" },
  { key: "staffManage", label: "担当者の登録・変更・削除（責任者でない担当者）", screen: "担当者管理", default: "manager", text: "責任者でない担当者の登録・名前やIDの変更・無効化・削除・パスの上書き・担当者カードの発行。" },
  { key: "auditView", label: "操作ログを見る", screen: "操作ログ", default: "manager", text: "会計・取消・レジ・担当者・設定の操作の記録を見る。" },
  { key: "storeSettings", label: "店舗の情報・ロゴの変更", screen: "店舗情報", default: "manager", text: "すべてのレシートに印字する店名・住所・登録番号・ロゴを変える。" },
  { key: "deviceSettings", label: "機器の使う・使わないの切り替え", screen: "機器設定", default: "manager", text: "全端末のレシートプリンタ・QRリーダーをオン／オフする。" },
] as const satisfies readonly { key: string; label: string; screen: string; default: PermissionLevel; text: string }[];
export type PermissionKey = typeof PERMISSIONS[number]["key"];
export type PermissionSettings = Record<PermissionKey, PermissionLevel>;
export const PERMISSION_KEYS = PERMISSIONS.map(p => p.key) as PermissionKey[];
export const DEFAULT_PERMISSIONS = Object.fromEntries(PERMISSIONS.map(p => [p.key, p.default])) as PermissionSettings;

/**
 * 切り替えられない（いつも責任者だけ）操作と、その理由。権限タブに理由と一緒に出す。
 * どちらも、責任者でない担当者に開けると、自分を責任者にしたり権限を開けたりして、ほかの決まりがすべて意味をなくす。
 */
export const LOCKED_PERMISSIONS: { label: string; reason: string }[] = [
  { label: "権限の変更（この画面）", reason: "担当者が変えられると、責任者だけの操作を自分で「だれでも」に開けられてしまうため。" },
  { label: "責任者の登録・変更・削除（責任者の印を付ける・外す、責任者のパスの上書き・カード発行を含む）", reason: "担当者が自分や他人を責任者にできると、責任者だけの操作の決まりがすべて意味をなくすため。" },
];

const level = z.enum(["manager", "staff"]);
/** 保存の入力。全部の操作の値をそろえて送る（一部だけ送って残りが既定に戻ることがないように）。 */
export const permissionsSaveSchema = z.object({
  staffToken: staffTokenSchema,
  permissions: z.object(Object.fromEntries(PERMISSION_KEYS.map(key => [key, level])) as Record<PermissionKey, typeof level>).strict(),
}).strict();

/** Firestore の値から読み取る。ないとき・知らない値のときは、その操作の既定（今までと同じ動き）にする。 */
export function permissionsOf(data: Record<string, unknown> | undefined): PermissionSettings {
  return Object.fromEntries(PERMISSIONS.map(p => {
    const value = data?.[p.key];
    return [p.key, value === "manager" || value === "staff" ? value : p.default];
  })) as PermissionSettings;
}
/** その操作に責任者が要るか。 */
export const managerRequired = (settings: PermissionSettings, key: PermissionKey) => settings[key] !== "staff";
/** 切り替え中の担当者がその操作をできるか（画面のボタンの可否に使う。守りはサーバーの requirePermission）。 */
export const permitted = (settings: PermissionSettings, key: PermissionKey, staff: { signedIn: boolean; manager: boolean }) =>
  staff.signedIn && (staff.manager || !managerRequired(settings, key));
/** 変えた操作と、前 → 後（操作ログに残す）。 */
export function permissionChanges(current: PermissionSettings, next: PermissionSettings) {
  return PERMISSIONS.filter(p => current[p.key] !== next[p.key])
    .map(p => ({ key: p.key, label: p.label, change: `${PERMISSION_LEVEL_LABEL[current[p.key]]} → ${PERMISSION_LEVEL_LABEL[next[p.key]]}` }));
}
