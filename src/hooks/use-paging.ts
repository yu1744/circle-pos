"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * スクロールの代わりにページ送りで見せる。枠の実寸から1ページに収まる件数を求める。
 * 行の高さは CSS で固定し、ここでも同じ値を使う（行ごとに高さが変わると件数がずれるため）。
 */
export function usePaging<T>(items: T[], rowHeight: number, resetKey: unknown = null) {
  const ref = useRef<HTMLDivElement>(null);
  const [perPage, setPerPage] = useState(1);
  const [page, setPage] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setPerPage(Math.max(1, Math.floor(element.clientHeight / rowHeight)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [rowHeight]);
  useEffect(() => setPage(0), [resetKey]);
  const pageCount = Math.max(1, Math.ceil(items.length / perPage));
  const current = Math.min(page, pageCount - 1);
  return {
    ref, page: current, pageCount,
    visible: items.slice(current * perPage, (current + 1) * perPage),
    prev: () => setPage(Math.max(0, current - 1)),
    next: () => setPage(Math.min(pageCount - 1, current + 1)),
    /** 指定した項目があるページへ移る。 */
    show: (index: number) => { if (index >= 0) setPage(Math.floor(index / perPage)); },
  };
}
