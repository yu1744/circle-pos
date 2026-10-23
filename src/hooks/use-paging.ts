"use client";
import { useEffect, useLayoutEffect, useState, type CSSProperties } from "react";

/**
 * スクロールの代わりにページ送りで見せる。枠の実寸から1ページに収まる件数を求める。
 * 1列のリスト（minWidth なし）は、項目の高さを itemHeight に固定して数える。
 * カードの並び（minWidth あり）は、itemHeight を最低の高さとして行数を決め、枠の高さを行数で均等に分けて余白を残さない。
 * fillRows=false の場合は itemHeight を超えて引き伸ばさない（少数の商品を縦長にしない）。
 */
export function usePaging<T>(items: T[], options: { itemHeight: number; minWidth?: number; gap?: number; fillRows?: boolean }, resetKey: unknown = null) {
  const { itemHeight, minWidth, gap = 0, fillRows = true } = options;
  // 枠が作り直されたら（注文完了の画面から戻ったときなど）、新しい枠を測り直す。古い枠を測り続けると大きさ0として1件ずつになる。
  const [element, ref] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ columns: 1, rows: 1, rowHeight: itemHeight });
  const [page, setPage] = useState(0);
  useLayoutEffect(() => {
    if (!element) return;
    const measure = () => {
      const rows = Math.max(1, Math.floor((element.clientHeight + gap) / (itemHeight + gap)));
      setSize({
        columns: minWidth ? Math.max(1, Math.floor((element.clientWidth + gap) / (minWidth + gap))) : 1,
        rows, rowHeight: minWidth ? (fillRows ? Math.max(itemHeight, (element.clientHeight - gap * (rows - 1)) / rows) : Math.min(itemHeight, Math.max(0, (element.clientHeight - gap * (rows - 1)) / rows))) : itemHeight,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, itemHeight, minWidth, gap, fillRows]);
  useEffect(() => setPage(0), [resetKey]);
  const perPage = size.columns * size.rows;
  const pageCount = Math.max(1, Math.ceil(items.length / perPage));
  const current = Math.min(page, pageCount - 1);
  const style: CSSProperties = minWidth ? { gridTemplateColumns: `repeat(${size.columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${size.rows}, minmax(0, ${fillRows ? "1fr" : `${size.rowHeight}px`}))`, gap } : {};
  return {
    ref, style, page: current, pageCount, rowHeight: size.rowHeight,
    visible: items.slice(current * perPage, (current + 1) * perPage),
    prev: () => setPage(Math.max(0, current - 1)),
    next: () => setPage(Math.min(pageCount - 1, current + 1)),
  };
}
