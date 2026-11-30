import { useSyncExternalStore } from 'react';
import { localDayStart } from '@shared/tokenStats';

const LOOK_AGAIN_MS = 60_000;

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let shown = 0;

export function untilNextLook(now: number): number {
  return Math.max(250, Math.min(LOOK_AGAIN_MS, localDayStart(now, -1) - now));
}

function look(): void {
  timer = setTimeout(look, untilNextLook(Date.now()));
  const day = localDayStart(Date.now());
  if (day === shown) return;
  shown = day;
  for (const listener of listeners) listener();
}

export function subscribeLocalDay(listener: () => void): () => void {
  listeners.add(listener);
  if (timer === null) {
    shown = localDayStart(Date.now());
    timer = setTimeout(look, untilNextLook(Date.now()));
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
}

/** Local midnight of today (ms since epoch); the component draws again when the day changes */
export function useLocalDay(): number {
  return useSyncExternalStore(subscribeLocalDay, () => localDayStart(Date.now()));
}
