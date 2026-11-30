// Whether the whiteboard board is open, and what it shows.

import { useSyncExternalStore } from 'react';

export type BoardView =
  | { kind: 'overview' }
  // one workflow's step cards, edited on the board (or watched, while it runs).
  | { kind: 'workflow' }
  | { kind: 'gallery' };

export interface BoardState {
  open: boolean;
  openCount: number;
  view: BoardView;
  /** Where the office whiteboard is on screen when it was clicked (the board grows from it), or null */
  from: { x: number; y: number; w: number; h: number } | null;
  // The run being watched on the board (a live run), or null.
  runId: string | null;
  replayRunId: string | null;
}

let current: BoardState = {
  open: false,
  openCount: 0,
  view: { kind: 'overview' },
  from: null,
  runId: null,
  replayRunId: null,
};
const listeners = new Set<() => void>();

function set(next: BoardState): void {
  current = next;
  for (const l of listeners) l();
}

export const getBoardState = (): BoardState => current;

export function openBoard(
  options: { view?: BoardView; from?: BoardState['from']; runId?: string | null } = {},
): void {
  set({
    open: true,
    openCount: current.openCount + 1,
    view: options.view ?? { kind: 'overview' },
    from: options.from ?? null,
    runId: options.runId ?? null,
    replayRunId: null,
  });
}

export function closeBoard(): void {
  set({ ...current, open: false, runId: null, replayRunId: null });
}

export function showBoardView(view: BoardView): void {
  set({ ...current, view, runId: null, replayRunId: null });
}

export function watchRun(runId: string | null): void {
  set({ ...current, runId, replayRunId: null });
}

export function replayRun(runId: string | null): void {
  set({ ...current, replayRunId: runId, runId: null });
}

export function subscribeBoardState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useBoardState(): BoardState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
