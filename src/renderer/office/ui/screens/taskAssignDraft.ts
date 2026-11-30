// The card the user is about to assign

import { useSyncExternalStore } from 'react';

export interface TaskAssignDraft {
  taskId: string;
  agentId: string;
}

let current: TaskAssignDraft | null = null;
const listeners = new Set<() => void>();

function set(next: TaskAssignDraft | null): void {
  current = next;
  for (const l of listeners) l();
}

export function openTaskAssign(draft: TaskAssignDraft): void {
  set(draft);
}

export function closeTaskAssign(): void {
  set(null);
}

export function getTaskAssignDraft(): TaskAssignDraft | null {
  return current;
}

export function useTaskAssignDraft(): TaskAssignDraft | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
