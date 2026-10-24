import type { Product } from "@/types/order";
import { ProductPrice } from "./product-price";
import { salePriceOf, unitPrice } from "@/lib/products/domain";
import styles from "./recommendations.module.css";
export function KioskRecommendations({ products, disabled, priceOf, onAdd }: { products: Product[]; disabled: boolean; priceOf: (price: number, product: Product) => number; onAdd: (product: Product) => void }) {
  if (!products.length) return null;
  return <section className={styles.suggestions} aria-label="おすすめ商品"><h3>ご一緒にいかがですか？</h3><p>気になる商品があれば、こちらから追加できます。</p><div className={styles.cards}>{products.map(product => <article className={styles.card} key={product.id}>
    {product.imageUrl && <img src={product.imageUrl} alt="" referrerPolicy="no-referrer"/>}
    <div><h4>{product.name}</h4><ProductPrice product={{ price: priceOf(product.price, product), salePrice: salePriceOf(product) === null ? null : priceOf(unitPrice(product), product) }} tax/></div>
    <button type="button" disabled={disabled} onClick={() => onAdd(product)} aria-label={`${product.name}を追加`}>{product.options?.length ? "選んで追加" : "追加する"}</button>
  </article>)}</div></section>;
}
