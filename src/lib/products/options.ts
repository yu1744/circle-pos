export type ProductOption = { id: string; name: string; price: number };
export type CartLine = { productId: string; optionId?: string };
export const cartLineKey = (line: CartLine) => line.optionId ? `${line.productId}:${line.optionId}` : line.productId;
export function cartLineFromKey(key: string): CartLine {
  const [productId, optionId] = key.split(":");
  return { productId, ...(optionId ? { optionId } : {}) };
}
