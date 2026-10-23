import type { Product } from "@/types/order";
import { salePriceOf } from "@/lib/products/domain";
import { yen } from "./ui";
import styles from "./product-price.module.css";

/**
 * 商品の価格（税込）。セール中は元の価格に斜線を引いて小さく添え、セール価格を強調する。元の価格は商品に残したまま、注文はセール価格で受ける。
 * quantity を渡すと、その点数ぶんの金額にする（カート・注文内容の確認の明細）。tax で「税込」を添える（商品カード）。
 * セールでないときは今までどおり <strong> に金額だけを出すので、置き換えても見た目は変わらない。
 */
export function ProductPrice({ product, quantity = 1, tax = false }: { product: Pick<Product, "price" | "salePrice"> | undefined; quantity?: number; tax?: boolean }) {
  const price = product?.price ?? 0;
  const sale = product ? salePriceOf(product) : null;
  const taxLabel = tax && <small>税込</small>;
  if (sale === null) return <strong>{yen(price * quantity)}{taxLabel}</strong>;
  return <span className={styles.sale}>
    <s className={styles.list}><span className="visually-hidden">元の価格 </span>{yen(price * quantity)}</s>
    <strong className={styles.now}><span className="visually-hidden">セール価格 </span>{yen(sale * quantity)}{taxLabel}</strong>
  </span>;
}
