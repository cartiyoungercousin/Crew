// Whether the About window is open (opened from Settings, rendered once by the office).

import { useSyncExternalStore } from 'react';

let open = false;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (next === open) return;
  open = next;
  for (const l of listeners) l();
}

export const openAbout = (): void => set(true);
export const closeAbout = (): void => set(false);

export function useAboutOpen(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
  );
}
