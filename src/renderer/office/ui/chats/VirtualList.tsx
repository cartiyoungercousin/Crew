import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { VIRTUALIZE_OVER, virtualWindow } from './virtualWindow';

interface Props<T> {
  items: readonly T[];
  getKey: (item: T) => string;
  render: (item: T) => ReactNode;
  /** Drawn after the last row inside the scroll area (approvals, a waiting skeleton) */
  footer?: ReactNode;
  empty?: ReactNode;
  className?: string;
  label: string;
  estimate?: number;
}

export function VirtualList<T>({
  items,
  getKey,
  render,
  footer,
  empty,
  className,
  label,
  estimate = 72,
}: Props<T>) {
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [view, setView] = useState({ top: 0, height: 480 });

  // every drawn row is watched; what changed (one callback per frame, however many rows) goes into
  // the heights
  const observer = useMemo(() => {
    if (typeof ResizeObserver === 'undefined') return null;
    return new ResizeObserver((entries) => {
      setHeights((old) => {
        let next: Map<string, number> | null = null;
        for (const entry of entries) {
          const key = (entry.target as HTMLElement).dataset['key'];
          if (key === undefined) continue;
          const h = Math.round(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height);
          if (old.get(key) !== h) {
            next ??= new Map(old);
            next.set(key, h);
          }
        }
        return next ?? old;
      });
    });
  }, []);
  useEffect(() => () => observer?.disconnect(), [observer]);

  // the visible part: its top and height, kept current
  const readView = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setView((old) =>
      old.top === el.scrollTop && old.height === el.clientHeight
        ? old
        : { top: el.scrollTop, height: el.clientHeight },
    );
  }, []);
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(readView);
    o.observe(el);
    readView();
    return () => o.disconnect();
  }, [readView]);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    readView();
  }, [readView]);

  const windowed = items.length > VIRTUALIZE_OVER;
  const win = windowed
    ? virtualWindow({
        count: items.length,
        heightOf: (i) => heights.get(getKey(items[i]!)) ?? estimate,
        scrollTop: view.top,
        viewport: view.height,
      })
    : { start: 0, end: items.length, before: 0, after: 0, total: 0 };

  // new rows, a row that grew, an approval card: stay at the bottom if the user was there
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });

  // one ref function for every row (a new one per render would unobserve and observe each row again
  // on every draw)
  const rowRef = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el || !observer) return;
      observer.observe(el);
      return () => observer.unobserve(el);
    },
    [observer],
  );

  const rows = items.slice(win.start, win.end);
  return (
    <div
      ref={scroller}
      className={className}
      onScroll={onScroll}
      role="log"
      aria-live="polite"
      aria-label={label}
    >
      {items.length === 0 && empty}
      {win.before > 0 && <div style={{ height: win.before }} aria-hidden="true" />}
      {rows.map((item) => {
        const key = getKey(item);
        return (
          <div key={key} className="vrow" data-key={key} ref={rowRef}>
            {render(item)}
          </div>
        );
      })}
      {win.after > 0 && <div style={{ height: win.after }} aria-hidden="true" />}
      {footer}
    </div>
  );
}
