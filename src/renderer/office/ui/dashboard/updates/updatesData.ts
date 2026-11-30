import { useSyncExternalStore } from 'react';
import type { TurnSummary } from '@shared/runRecord';
import { localDayStart } from '@shared/tokenStats';
import { agentStore } from '../../../../shared/agentStore';
import { fetchTurns } from './updatesActions';

export const TURN_LIMIT = 400;
const REFRESH_MS = 350;
const SAFETY_MS = 30_000;

export interface UpdateTurns {
  turns: readonly TurnSummary[];
  loaded: boolean;
  // The history was full when it was read and its oldest row is still inside the week: totals are
  // "at least"
  mayBeCut: boolean;
}

let state: UpdateTurns = { turns: [], loaded: false, mayBeCut: false };
const listeners = new Set<() => void>();
let users = 0;
let off: (() => void) | null = null;
let refreshTimer = 0;
let safetyTimer = 0;
let inflight = false;
let again = false;

function signature(rows: readonly TurnSummary[]): string {
  return JSON.stringify(rows.map((r) => (r.outcome === 'running' ? { ...r, durationMs: 0 } : r)));
}

function publish(next: UpdateTurns): void {
  state = next;
  for (const l of listeners) l();
}

async function load(): Promise<void> {
  if (inflight) {
    again = true;
    return;
  }
  inflight = true;
  try {
    const from = localDayStart(Date.now(), 6);
    const rows = await fetchTurns({ limit: TURN_LIMIT, extras: true, from });
    const oldest = rows.at(-1);
    const mayBeCut = rows.length >= TURN_LIMIT && oldest !== undefined && oldest.startedAt >= from;
    if (
      !state.loaded ||
      mayBeCut !== state.mayBeCut ||
      signature(rows) !== signature(state.turns)
    ) {
      publish({ turns: rows, loaded: true, mayBeCut });
    }
  } catch {
    if (!state.loaded) publish({ ...state, loaded: true });
  } finally {
    inflight = false;
    if (again) {
      again = false;
      refreshSoon();
    }
  }
}

function refreshSoon(): void {
  if (refreshTimer !== 0) return;
  refreshTimer = window.setTimeout(() => {
    refreshTimer = 0;
    void load();
  }, REFRESH_MS);
}

export function retainUpdateTurns(): () => void {
  users += 1;
  if (users === 1) {
    agentStore.start();
    off = agentStore.subscribeEvents((_agent, event) => {
      if (event?.type === 'turn_start' || event?.type === 'turn_end') refreshSoon();
    });
    safetyTimer = window.setInterval(() => void load(), SAFETY_MS);
    void load();
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    users -= 1;
    if (users === 0) {
      off?.();
      off = null;
      window.clearInterval(safetyTimer);
      window.clearTimeout(refreshTimer);
      refreshTimer = 0;
    }
  };
}

export function refreshUpdateTurns(): void {
  void load();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useUpdateTurns(): UpdateTurns {
  return useSyncExternalStore(subscribe, () => state);
}

/** For tests: forget everything */
export function resetUpdateTurnsForTest(): void {
  state = { turns: [], loaded: false, mayBeCut: false };
  users = 0;
  inflight = false;
  again = false;
}
