// "Show debug tools" (frame-rate meter, state preview panel)

import { useSyncExternalStore } from 'react';

const KEY = 'crew.debugTools';
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

let current = read();

export function setDebugTools(on: boolean): void {
  current = on;
  try {
    window.localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // storage can be unavailable; the flag still works for this session
  }
  for (const l of listeners) l();
}

export function useDebugTools(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
