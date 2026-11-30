import { useSyncExternalStore } from 'react';
import { endingOf, firstAgentOf, newArmedRuns, type RunEnding } from '@shared/workflowAlarm';
import type { WorkflowRunView } from '@shared/workflow';
import { workflowStore } from '../../shared/workflowStore';

export interface FxState {
  ringing: ReadonlyMap<string, number>;
  endings: ReadonlyMap<string, { kind: RunEnding; runId: string; at: number }>;
}

export interface ArmedStart {
  run: WorkflowRunView;
  agentId: string | null;
}

const RING_MS = 6000;
const ENDING_MS = 12_000;

let state: FxState = { ringing: new Map(), endings: new Map() };
const listeners = new Set<() => void>();
const startListeners = new Set<(start: ArmedStart) => void>();
const endListeners = new Set<(run: WorkflowRunView, ending: RunEnding) => void>();

function set(next: FxState): void {
  state = next;
  for (const l of listeners) l();
}

export const getFx = (): FxState => state;

export function useWorkflowEffects(): FxState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

// A trigger started a run: ring, walk to the board.
export function onArmedStart(listener: (start: ArmedStart) => void): () => void {
  startListeners.add(listener);
  return () => startListeners.delete(listener);
}

export function onRunEnd(listener: (run: WorkflowRunView, ending: RunEnding) => void): () => void {
  endListeners.add(listener);
  return () => endListeners.delete(listener);
}

let started = false;

export function startWorkflowEffects(): () => void {
  if (started) return () => undefined;
  started = true;
  workflowStore.start();
  const seenStart = new Set<string>();
  const seenEnd = new Set<string>();
  let primed = false;
  const timers = new Set<number>();

  const expireRing = (workflowId: string): void => {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      const ringing = new Map(state.ringing);
      ringing.delete(workflowId);
      set({ ...state, ringing });
    }, RING_MS);
    timers.add(timer);
  };
  const expireEnding = (workflowId: string): void => {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      const endings = new Map(state.endings);
      endings.delete(workflowId);
      set({ ...state, endings });
    }, ENDING_MS);
    timers.add(timer);
  };

  const look = (): void => {
    const runs = workflowStore.getRuns();
    if (!primed) {
      for (const r of runs) {
        seenStart.add(r.id);
        if (r.status === 'done' || r.status === 'stopped') seenEnd.add(r.id);
      }
      // an empty first list may only mean the snapshot has not arrived yet: prime again on the next
      // one
      primed = runs.length > 0 || workflowStore.getWorkflows().length > 0;
      return;
    }
    for (const run of newArmedRuns(seenStart, runs)) {
      seenStart.add(run.id);
      const ringing = new Map(state.ringing);
      ringing.set(run.workflowId, Date.now());
      set({ ...state, ringing });
      expireRing(run.workflowId);
      for (const l of startListeners) l({ run, agentId: firstAgentOf(run) });
    }
    for (const run of runs) seenStart.add(run.id);
    for (const run of runs) {
      const ending = endingOf(run);
      if (ending === null || seenEnd.has(run.id)) continue;
      seenEnd.add(run.id);
      const endings = new Map(state.endings);
      endings.set(run.workflowId, { kind: ending, runId: run.id, at: Date.now() });
      set({ ...state, endings });
      expireEnding(run.workflowId);
      for (const l of endListeners) l(run, ending);
    }
  };

  const unsubscribe = workflowStore.subscribe(look);
  look();
  return () => {
    unsubscribe();
    for (const t of timers) window.clearTimeout(t);
    started = false;
  };
}
