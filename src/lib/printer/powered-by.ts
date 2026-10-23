import { RECEIPT_LOGOS } from "./logo";

/**
 * レシートの末尾の「Powered by」に入れるシステムの提供元（SoLaLabs）。ロゴの下に、住所とホームページを小さく入れる。
 * どれも solalabs.jp に載せている公開の情報なので、店舗の情報（Firestore）とは違い、コードに置く。
 */
export const POWERED_BY = {
  logo: RECEIPT_LOGOS.poweredBy,
  address: ["〒150-0043 東京都渋谷区道玄坂1丁目10番8号", "渋谷道玄坂東急ビル2F−C"],
  url: "solalabs.jp",
};
