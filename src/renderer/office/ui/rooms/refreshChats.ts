// "Look for new chats now"

import { useSyncExternalStore } from 'react';

export type RefreshState = 'idle' | 'looking' | 'done';

// How long "Up to date" stays before the control goes quiet again.
export const DONE_MS = 2200;
export const MIN_LOOKING_MS = 450;

let state: RefreshState = 'idle';
let doneTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: RefreshState): void {
  if (next === state) return;
  state = next;
  for (const l of listeners) l();
}

export function useRefreshState(): RefreshState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export async function refreshChats(): Promise<void> {
  if (state === 'looking') return;
  if (doneTimer !== null) clearTimeout(doneTimer);
  doneTimer = null;
  set('looking');
  const started = Date.now();
  try {
    await window.crew.externalRefresh();
  } catch {
    // the slow scan still runs; "Up to date" below only says this look is over
  }
  const wait = Math.max(0, MIN_LOOKING_MS - (Date.now() - started));
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  set('done');
  doneTimer = setTimeout(() => {
    doneTimer = null;
    set('idle');
  }, DONE_MS);
}

export function refreshText(s: RefreshState): string {
  if (s === 'looking') return 'Looking…';
  if (s === 'done') return 'Up to date';
  return 'Look for new chats';
}
