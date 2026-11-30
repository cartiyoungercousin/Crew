// Whether the Workflows panel is open, and what it should show first.

import { useSyncExternalStore } from 'react';

export interface WorkflowPanelState {
  open: boolean;
  openCount: number;
  runId: string | null;
}

let current: WorkflowPanelState = { open: false, openCount: 0, runId: null };
const listeners = new Set<() => void>();

function set(next: WorkflowPanelState): void {
  current = next;
  for (const l of listeners) l();
}

export function openWorkflowPanel(runId: string | null = null): void {
  set({ open: true, openCount: current.openCount + 1, runId });
}

export function closeWorkflowPanel(): void {
  set({ ...current, open: false, runId: null });
}

export function toggleWorkflowPanel(): void {
  if (current.open) closeWorkflowPanel();
  else openWorkflowPanel();
}

export const getWorkflowPanel = (): WorkflowPanelState => current;
export function subscribeWorkflowPanel(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useWorkflowPanel(): WorkflowPanelState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
