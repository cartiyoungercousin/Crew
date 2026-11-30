import { useSyncExternalStore } from 'react';
import { formatSpan } from '@shared/dashboard';

// One shared one-second clock for every timer on the page

const listeners = new Set<() => void>();
let now = Date.now();
let timer = 0;

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    now = Date.now();
    timer = window.setInterval(() => {
      now = Date.now();
      for (const l of listeners) l();
    }, 1000);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.clearInterval(timer);
  };
}

export function useTick(): number {
  return useSyncExternalStore(subscribe, () => now);
}

// "2:14": how long since `since` (ms since epoch), ticking. Nothing when it is not known.
export function Elapsed({ since }: { since: number | null }) {
  const current = useTick();
  if (since === null) return null;
  return <span className="dash-elapsed">{formatSpan(current - since)}</span>;
}
