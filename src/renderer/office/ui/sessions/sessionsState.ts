// Whether a room's Sessions list is open, and for which folder.

import { useSyncExternalStore } from 'react';

export interface SessionsOpen {
  folder: string;
  name: string;
}

let open: SessionsOpen | null = null;
const listeners = new Set<() => void>();

function set(next: SessionsOpen | null): void {
  if (next === open) return;
  open = next;
  for (const l of listeners) l();
}

export const openSessions = (target: SessionsOpen): void => set(target);
export const closeSessions = (): void => set(null);

// For code outside React (the navigation history): the list that is open now, and a way to hear
// about changes
export const getSessionsOpen = (): SessionsOpen | null => open;
export function subscribeSessions(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSessionsOpen(): SessionsOpen | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
  );
}
