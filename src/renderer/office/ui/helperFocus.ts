// "Open this helper in its parent's chat"

import { useSyncExternalStore } from 'react';

export interface HelperFocus {
  agentId: string;
  helperId: string;
  // Changes with every request, so asking twice for the same helper highlights it twice.
  nonce: number;
}

let pending: HelperFocus | null = null;
let nonce = 0;
const listeners = new Set<() => void>();

export function focusHelper(agentId: string, helperId: string): void {
  pending = { agentId, helperId, nonce: ++nonce };
  for (const l of listeners) l();
}

export function useHelperFocus(agentId: string): HelperFocus | null {
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pending,
  );
  return current !== null && current.agentId === agentId ? current : null;
}
