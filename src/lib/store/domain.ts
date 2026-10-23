import { z } from "zod";
import { staffTokenSchema } from "@/lib/staff/domain";
import { taxModeOf, type TaxMode } from "@/lib/orders/tax";
import { DEFAULT_PAYMENT_METHODS, type PaymentMethod } from "./payment-methods";

/**
 * 店舗の情報（settings/store に置く）。レシート・領収書の発行者として印字する。
 * 公開できない情報をリポジトリに置かないため、店名・住所などはコードや環境変数ではなく Firestore に持ち、責任者が画面から変える。
 * registrationNumber は適格請求書発行事業者の登録番号（T+13桁）。登録していないときは空にする（領収書に登録番号を印字しない）。
 * taxMode は内税（商品の価格は税込）か外税（税抜で登録し、お会計で消費税を足す）か。切り替えると登録済みの価格の意味も変わる。
 * name は店舗の名前（模擬店の名前など）、seller は販売者の名前（運営する団体・会社の名前。任意）。
 * contact は問い合わせの担当（名前・係など）、email は問い合わせ先のメールアドレス。どちらも任意。
 */
/**
 * poweredBy はレシートの末尾に「Powered by SoLaLabs」を印字するか（既定は印字する）。
 * poweredByMessage は、その Powered by の枠の中（SoLaLabs のロゴの下）に入れる自由な文（任意）。Powered by を印字しないときは出さない。
 * environment は、この Firebase プロジェクトが開発用（dev）か本番（live）か。dev のときだけ上部バーに「DEV・開発環境」を出す。
 * dev と本番は別のプロジェクトなので、ビルドの環境変数ではなくそれぞれの Firestore に持ち、画面から切り替える（未設定は live）。
 */
export type StoreSettings = { name: string; seller: string; address: string[]; url: string; tel: string; email: string; contact: string; registrationNumber: string; taxMode: TaxMode; poweredBy: boolean; poweredByMessage: string; receiptMessage?: string; paymentMethods?: PaymentMethod[]; environment?: AppEnvironment };
export type AppEnvironment = "live" | "dev";
export const EMPTY_STORE: StoreSettings = { name: "", seller: "", address: [], url: "", tel: "", email: "", contact: "", registrationNumber: "", taxMode: "inclusive", poweredBy: true, poweredByMessage: "", receiptMessage: "", paymentMethods: [...DEFAULT_PAYMENT_METHODS], environment: "live" };
/** 住所は3行まで（80mm 紙で1行に収まる長さ）。 */
export const STORE_ADDRESS_LINES = 3;
const line = (max: number) => z.string().trim().max(max);
/** 店舗の情報の項目（画面の入力チェックとサーバーで同じものを使う）。 */
export const storeFieldsSchema = z.object({
  name: line(40),
  // 販売者名は後から足した項目なので、送られてこなければ空にする。
  seller: line(40).default(""),
  address: z.array(line(48)).max(STORE_ADDRESS_LINES).transform(lines => lines.filter(Boolean)),
  url: z.union([z.literal(""), z.url().max(200).refine(value => new URL(value).protocol === "https:", { message: "URL は https:// で始めてください。" })]),
  tel: z.union([z.literal(""), z.string().regex(/^[0-9-]{6,20}$/, "電話番号は数字とハイフンで入力してください。")]),
  // 担当・メールは後から足した項目なので、送られてこなければ空にする（足す前の画面・テストからの保存も通す）。
  email: z.union([z.literal(""), z.email("メールアドレスの形で入力してください。").max(100)]).default(""),
  contact: line(40).default(""),
  registrationNumber: z.union([z.literal(""), z.string().regex(/^T\d{13}$/, "登録番号は T と13桁の数字です。")]),
  // 内税・外税。後から足した項目なので、送られてこなければ内税にする。
  taxMode: z.enum(["inclusive", "exclusive"]).default("inclusive"),
  poweredBy: z.boolean().default(true),
  // 改行はそのまま印字する。紙の末尾に小さく入れるので、長さと行数を抑え、印字できない制御文字は断る。
  poweredByMessage: z.string().transform(value => value.replace(/\r\n?/g, "\n").trim()).pipe(z.string().max(200, "Powered by のメッセージは200文字以内で入力してください。")
    .refine(value => value.split("\n").length <= 4, "Powered by のメッセージは4行以内で入力してください。")
    .refine(value => !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value), "印字できない制御文字が含まれています。")).default(""),
  paymentMethods: z.array(z.enum(DEFAULT_PAYMENT_METHODS as [PaymentMethod, ...PaymentMethod[]])).max(DEFAULT_PAYMENT_METHODS.length)
    .refine(methods => new Set(methods).size === methods.length, "同じ決済方法を重複して選択できません。").default(() => [...DEFAULT_PAYMENT_METHODS]),
  receiptMessage: z.string().transform(value => value.replace(/\r\n?/g, "\n").trim()).pipe(z.string().max(300, "下部のメッセージは300文字以内で入力してください。")
    .refine(value => value.split("\n").length <= 6, "下部のメッセージは6行以内で入力してください。")
    .refine(value => !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value), "印字できない制御文字が含まれています。")).default(""),
  // 環境の表示。後から足した項目なので、送られてこなければ本番（表示なし）にする。
  environment: z.enum(["live", "dev"]).default("live"),
}).strict();
/** 保存の入力（担当者のトークン付き）。 */
export const storeSettingsSchema = storeFieldsSchema.extend({ staffToken: staffTokenSchema }).strict();

/** Firestore の値から読み取る（項目がない・形が違うときは空にする）。 */
export function storeSettingsOf(data: Record<string, unknown> | undefined): StoreSettings {
  const text = (value: unknown) => typeof value === "string" ? value : "";
  return {
    name: text(data?.name), seller: text(data?.seller),
    address: Array.isArray(data?.address) ? data.address.filter((value): value is string => typeof value === "string" && value !== "").slice(0, STORE_ADDRESS_LINES) : [],
    url: text(data?.url), tel: text(data?.tel), email: text(data?.email), contact: text(data?.contact), registrationNumber: text(data?.registrationNumber),
    taxMode: taxModeOf(data?.taxMode),
    poweredBy: data?.poweredBy !== false, poweredByMessage: text(data?.poweredByMessage),
    receiptMessage: text(data?.receiptMessage),
    paymentMethods: Array.isArray(data?.paymentMethods)
      ? DEFAULT_PAYMENT_METHODS.filter(id => (data.paymentMethods as unknown[]).includes(id)) : [...DEFAULT_PAYMENT_METHODS],
    environment: data?.environment === "dev" ? "dev" : "live",
  };
}
