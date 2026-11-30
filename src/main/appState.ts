// A tiny observable store.

import type { AppState } from '@shared/state';
import { OVERLAY_HOTKEY } from '@shared/constants';

export type Listener<T> = (state: T, previous: T) => void;

export interface Store<T> {
  get(): T;
  // Merge a partial update; listeners run only if something actually changed.
  set(patch: Partial<T>): void;
  subscribe(listener: Listener<T>): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<Listener<T>>();

  return {
    get: () => state,
    set(patch) {
      const previous = state;
      const next = { ...state, ...patch };
      const changed = (Object.keys(patch) as (keyof T)[]).some(
        (key) => JSON.stringify(previous[key]) !== JSON.stringify(next[key]),
      );
      if (!changed) return;
      state = next;
      listeners.forEach((listener) => listener(state, previous));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const appState = createStore<AppState>({
  viewMode: 'office',
  deskModeVisible: false,
  officeHidden: false,
  officeClosed: false,
  deskSnoozeUntil: null,
  deskFullscreenHidden: false,
  focusMode: false,
  calls: { ringing: null, queue: [] },
  hotkey: { accelerator: OVERLAY_HOTKEY, registered: false },
  sqlite: { driver: 'not opened', schemaVersion: 0 },
  cliStatus: null,
  usage: { userTurns: 0, appInitiatedCalls: 0 },
});
