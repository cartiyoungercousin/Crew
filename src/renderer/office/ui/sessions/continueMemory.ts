import { useSyncExternalStore } from 'react';

export type ContinueMemory = 'continued' | 'dismissed';

const KEY = 'crew.continueInCrew.v1';
const MAX_ENTRIES = 500;

let cache: Record<string, ContinueMemory> | null = null;
const listeners = new Set<() => void>();

function load(): Record<string, ContinueMemory> {
  if (cache) return cache;
  cache = {};
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
      for (const [id, value] of Object.entries(raw)) {
        if (value === 'continued' || value === 'dismissed') cache[id] = value;
      }
    }
  } catch {
    // storage unavailable or damaged: start empty
  }
  return cache;
}

function save(): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(load()));
  } catch {
    // the in-memory copy still holds for this window
  }
}

function notify(): void {
  // a new object so useSyncExternalStore sees a change
  cache = { ...load() };
  listeners.forEach((l) => l());
}

export function getContinueMemory(sessionId: string | null): ContinueMemory | null {
  if (!sessionId) return null;
  return load()[sessionId] ?? null;
}

/** Remember what the user did. `continued` is never downgraded to `dismissed`. */
export function rememberContinue(sessionId: string, memory: ContinueMemory): void {
  const all = load();
  if (all[sessionId] === 'continued' || all[sessionId] === memory) return;
  const ids = Object.keys(all);
  if (ids.length >= MAX_ENTRIES) delete all[ids[0]!]; // oldest first (insertion order)
  all[sessionId] = memory;
  save();
  notify();
}

export function resetContinueMemory(): void {
  cache = {};
  save();
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // another window (the overlay) changed it
  const onStorage = (event: StorageEvent) => {
    if (event.key !== KEY && event.key !== null) return;
    cache = null;
    load();
    listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useContinueMemory(sessionId: string | null): ContinueMemory | null {
  return useSyncExternalStore(
    subscribe,
    () => getContinueMemory(sessionId),
    () => null,
  );
}
