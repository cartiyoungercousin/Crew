import { useSyncExternalStore } from 'react';

export interface RunViewTarget {
  agentId: string;
  turnId?: string;
}

export type RunViewMode = 'run' | 'history';

export interface RunViewState {
  open: boolean;
  mode: RunViewMode;
  agentId: string | null;
  turnId: string | null;
  // the history was opened narrowed to this agent.
  historyAgentId: string | null;
  openCount: number;
  fromHistory: boolean;
}

const CLOSED: RunViewState = {
  open: false,
  mode: 'history',
  agentId: null,
  turnId: null,
  historyAgentId: null,
  openCount: 0,
  fromHistory: false,
};

let current: RunViewState = CLOSED;
const listeners = new Set<() => void>();

function set(next: RunViewState): void {
  current = next;
  for (const l of listeners) l();
}

/** the entry point for everything else: show the flowchart of an agent's turn */
export function openRunView(target: RunViewTarget): void {
  set({
    open: true,
    mode: 'run',
    agentId: target.agentId,
    turnId: target.turnId ?? null,
    historyAgentId: null,
    openCount: current.openCount + 1,
    fromHistory: false,
  });
}

/** Show the history of runs, across every agent and room (or just one agent's) */
export function openRunHistory(filter: { agentId?: string } = {}): void {
  set({
    open: true,
    mode: 'history',
    agentId: null,
    turnId: null,
    historyAgentId: filter.agentId ?? null,
    openCount: current.openCount + 1,
    fromHistory: false,
  });
}

/** From the history list: open one of its turns (Back returns to the list) */
export function openRunFromHistory(target: Required<RunViewTarget>): void {
  set({
    ...current,
    open: true,
    mode: 'run',
    agentId: target.agentId,
    turnId: target.turnId,
    fromHistory: true,
  });
}

export function backToHistory(): void {
  set({ ...current, mode: 'history', agentId: null, turnId: null, fromHistory: false });
}

export function closeRunView(): void {
  set({ ...CLOSED, openCount: current.openCount });
}

export function toggleRunHistory(): void {
  if (current.open) closeRunView();
  else openRunHistory();
}

export function getRunViewState(): RunViewState {
  return current;
}

export function subscribeRunView(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useRunView(): RunViewState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
