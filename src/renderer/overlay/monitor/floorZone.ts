import { useLayoutEffect, type RefObject } from 'react';
import type { FloorRange } from '../scene/hangout';

export type FloorZoneReport = (key: string, range: FloorRange | null) => void;

export function useFloorZone(
  ref: RefObject<HTMLElement | null>,
  key: string,
  shown: boolean,
  where: string,
  report: FloorZoneReport | undefined,
): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!report || !shown || !el) return;
    const send = () => {
      const r = el.getBoundingClientRect();
      report(key, { from: r.left, to: r.right });
    };
    send();
    const observer = new ResizeObserver(send);
    observer.observe(el);
    // the panel sits against the window's right or bottom edge
    window.addEventListener('resize', send);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', send);
      report(key, null);
    };
  }, [ref, key, shown, where, report]);
}
