import { useSyncExternalStore } from 'react';
import {
  fromArchiveTurn,
  fromSummary,
  mergeTurns,
  outcomeClass,
  type ModTurn,
} from '@shared/dashModules/turns';
import { localDayStart } from '@shared/tokenStats';
import { agentStore } from '../../../../../shared/agentStore';
import { fetchArchive, fetchHistory } from './modulesActions';

export const MODULE_DAYS = 30;
const HISTORY_LIMIT = 400;
const REFRESH_MS = 1500;
const SAFETY_MS = 30_000;

export interface ModuleTurns {
  // Finished and running turns of the window, newest first.
  turns: readonly ModTurn[];
  loaded: boolean;
  // The earliest time the list is complete from: a list that was cut only reaches back to its
  // oldest turn
  horizon: number;
  cut: boolean;
  finished: number;
  anyTokens: boolean;
  anyTests: boolean;
  anyFacts: boolean;
}

const EMPTY: ModuleTurns = {
  turns: [],
  loaded: false,
  horizon: 0,
  cut: false,
  finished: 0,
  anyTokens: false,
  anyTests: false,
  anyFacts: false,
};

let state: ModuleTurns = EMPTY;
const listeners = new Set<() => void>();
let users = 0;
let off: (() => void) | null = null;
let refreshTimer = 0;
let safetyTimer = 0;
let inflight = false;
let again = false;

/** What makes two answers the same to the page (a running turn's growing length is not a change) */
function signature(turns: readonly ModTurn[], horizon: number, cut: boolean): string {
  const head = turns
    .slice(0, 12)
    .map(
      (t) =>
        `${t.key}:${t.outcome}:${t.endedAt ?? ''}:${t.usage ? 1 : 0}:${t.testRuns}:${t.facts ? 1 : 0}`,
    )
    .join(',');
  const tail = turns.at(-1);
  return `${turns.length}|${head}|${tail?.key ?? ''}|${horizon}|${cut}`;
}

function publish(next: ModuleTurns): void {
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
    const from = localDayStart(Date.now(), MODULE_DAYS - 1);
    const [history, archive] = await Promise.all([
      fetchHistory({ limit: HISTORY_LIMIT, extras: true, from }).catch(() => []),
      fetchArchive(MODULE_DAYS).catch(() => null),
    ]);
    const rich = history.map(fromSummary);
    const merged = mergeTurns(rich, archive ? archive.turns.map(fromArchiveTurn) : []);
    // How far back the list is complete.
    const oldestHistory = history.at(-1);
    const historyCut =
      history.length >= HISTORY_LIMIT &&
      oldestHistory !== undefined &&
      oldestHistory.startedAt >= from;
    const oldestArchive = archive?.turns.at(-1);
    const cut = archive ? archive.cut : historyCut;
    const horizon = cut
      ? Math.max(
          from,
          archive
            ? (oldestArchive?.endedAt ?? oldestArchive?.startedAt ?? from)
            : (oldestHistory?.startedAt ?? from),
        )
      : from;
    if (
      !state.loaded ||
      signature(merged, horizon, cut) !== signature(state.turns, state.horizon, state.cut)
    ) {
      let finished = 0;
      let anyTokens = false;
      let anyTests = false;
      let anyFacts = false;
      for (const t of merged) {
        if (outcomeClass(t.outcome) === null) continue;
        finished += 1;
        if (t.usage) anyTokens = true;
        if (t.testRuns > 0) anyTests = true;
        if (t.facts) anyFacts = true;
      }
      publish({
        turns: merged,
        loaded: true,
        horizon,
        cut,
        finished,
        anyTokens,
        anyTests,
        anyFacts,
      });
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

// Start keeping the turns fresh. Returns the function that lets go (the last one out stops all
// work).
export function retainModuleTurns(): () => void {
  users += 1;
  if (users === 1) {
    agentStore.start();
    off = agentStore.subscribeEvents((_agent, event) => {
      if (event?.type === 'turn_end') refreshSoon();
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

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useModuleTurns(): ModuleTurns {
  return useSyncExternalStore(subscribe, () => state);
}

export const useHasHistory = (): boolean =>
  useSyncExternalStore(subscribe, () => !state.loaded || state.finished > 0);
export const useHasTokens = (): boolean =>
  useSyncExternalStore(subscribe, () => !state.loaded || state.anyTokens);
export const useHasFacts = (): boolean =>
  useSyncExternalStore(subscribe, () => !state.loaded || state.anyFacts);
