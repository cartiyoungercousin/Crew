// A list that re-orders without a jump.

import { useLayoutEffect, useRef, type RefObject } from 'react';

export function useFlip<T extends HTMLElement>(order: string): RefObject<T | null> {
  const list = useRef<T>(null);
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const next = new Map<string, number>();
    const moved: [HTMLElement, number][] = [];
    for (const row of el.querySelectorAll<HTMLElement>(':scope > [data-flip]')) {
      const top = row.offsetTop;
      next.set(row.dataset['flip']!, top);
      const was = tops.current.get(row.dataset['flip']!);
      if (was !== undefined && was !== top) moved.push([row, was - top]);
    }
    tops.current = next;
    if (moved.length === 0) return;
    for (const [row, dy] of moved) {
      row.style.transition = 'none';
      row.style.transform = `translateY(${dy}px)`;
    }
    void el.offsetHeight; // the starting place is committed before the ease begins
    for (const [row] of moved) {
      row.style.transition = '';
      row.style.transform = '';
    }
  }, [order]);
  return list;
}
