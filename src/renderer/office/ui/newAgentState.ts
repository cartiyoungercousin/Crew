// Whether the "Hire a new agent" dialog is open.

import { useSyncExternalStore } from 'react';

let open = false;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (next === open) return;
  open = next;
  for (const l of listeners) l();
}

export const openNewAgent = (): void => {
  set(true);
};
export const closeNewAgent = (): void => set(false);

export function useNewAgentOpen(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
  );
}
