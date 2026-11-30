// Whether the start panel ("What do you want to build?") is open

import { useSyncExternalStore } from 'react';

export interface StartOpen {
  sentence: string;
  phase: 'type' | 'sheet';
}

let open: StartOpen | null = null;
const listeners = new Set<() => void>();

function set(next: StartOpen | null): void {
  if (next === open) return;
  open = next;
  for (const l of listeners) l();
}

export const openStart = (options: Partial<StartOpen> = {}): void =>
  set({ sentence: options.sentence ?? '', phase: options.phase ?? 'type' });
export const closeStart = (): void => set(null);
export const getStartOpen = (): StartOpen | null => open;

export function useStartOpen(): StartOpen | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
  );
}
