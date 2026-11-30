import { useSyncExternalStore } from 'react';

export type RenameField = 'name' | 'role';

export interface RenameStore {
  count: number;
  pending: { agentId: string; field: RenameField } | null;
}

let current: RenameStore = { count: 0, pending: null };
const listeners = new Set<() => void>();

function set(next: RenameStore): void {
  current = next;
  for (const l of listeners) l();
}

export function requestRename(agentId: string, field: RenameField = 'name'): void {
  set({ count: current.count + 1, pending: { agentId, field } });
}

export function takeRenameRequest(agentId: string): void {
  if (current.pending?.agentId === agentId) set({ count: current.count, pending: null });
}

export function useRenameRequest(): RenameStore {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

// The signal a field passes to InlineEdit: the request count while a request for it is pending,
// else 0.
export function signalFor(store: RenameStore, agentId: string, field: RenameField): number {
  const p = store.pending;
  return p && p.agentId === agentId && p.field === field ? store.count : 0;
}
