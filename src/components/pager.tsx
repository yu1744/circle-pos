"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** ページ送りのボタン。タッチで押しやすいよう大きく取り、1ページで収まるときも位置を変えないため常に出す。 */
export function Pager({ page, pageCount, onPrev, onNext }: { page: number; pageCount: number; onPrev: () => void; onNext: () => void }) {
  return <div className="pager">
    <button type="button" className="secondary" disabled={page === 0} onClick={onPrev} aria-label="前のページ"><ChevronLeft size={24}/>前へ</button>
    <span className="pager-count"><b>{page + 1}</b> / {pageCount}</span>
    <button type="button" className="secondary" disabled={page >= pageCount - 1} onClick={onNext} aria-label="次のページ">次へ<ChevronRight size={24}/></button>
  </div>;
}
