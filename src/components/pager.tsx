"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** ページ送りのボタン。タッチで押しやすいよう大きく取り、1ページで収まるときも位置を変えないため常に出す。 */
export function Pager({ page, pageCount, onPrev, onNext, remainingItems }: { page: number; pageCount: number; onPrev: () => void; onNext: () => void; remainingItems?: number }) {
  return <div className={`pager ${remainingItems !== undefined ? "pager-products" : ""}`}>
    <button type="button" className="secondary" disabled={page === 0} onClick={onPrev} aria-label="前のページ"><ChevronLeft size={24}/>前へ</button>
    <span className="pager-count"><b>{page + 1}</b> / {pageCount}{remainingItems !== undefined && <small>ページ</small>}</span>
    <button type="button" className={remainingItems !== undefined && page < pageCount - 1 ? "" : "secondary"} disabled={page >= pageCount - 1} onClick={onNext} aria-label="次のページ">{remainingItems !== undefined && page < pageCount - 1 ? <span className="pager-next-label"><b>{page + 2}ページ目の商品を見る</b><small>この先にあと{remainingItems}品あります</small></span> : "次へ"}<ChevronRight size={24}/></button>
  </div>;
}
