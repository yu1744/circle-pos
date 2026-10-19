"use client";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

/**
 * スクロールの代わりにページ送りで見せる。枠の実寸から1ページに収まる件数を求める。
 * 項目の高さは固定し、ここで渡した値を CSS にも使う（項目ごとに高さが変わると件数がずれるため）。
 * minWidth を渡すとカードの並び（列×行）として、渡さなければ1列のリストとして数える。
 */
export function usePaging<T>(items: T[], options: { itemHeight: number; minWidth?: number; gap?: number }, resetKey: unknown = null) {
  const { itemHeight, minWidth, gap = 0 } = options;
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ columns: 1, rows: 1 });
  const [page, setPage] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setSize({
      columns: minWidth ? Math.max(1, Math.floor((element.clientWidth + gap) / (minWidth + gap))) : 1,
      rows: Math.max(1, Math.floor((element.clientHeight + gap) / (itemHeight + gap))),
    });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [itemHeight, minWidth, gap]);
  useEffect(() => setPage(0), [resetKey]);
  const perPage = size.columns * size.rows;
  const pageCount = Math.max(1, Math.ceil(items.length / perPage));
  const current = Math.min(page, pageCount - 1);
  const style: CSSProperties = minWidth ? { gridTemplateColumns: `repeat(${size.columns}, minmax(0, 1fr))`, gridAutoRows: `${itemHeight}px`, gap } : {};
  return {
    ref, style, page: current, pageCount,
    visible: items.slice(current * perPage, (current + 1) * perPage),
    prev: () => setPage(Math.max(0, current - 1)),
    next: () => setPage(Math.min(pageCount - 1, current + 1)),
  };
}
