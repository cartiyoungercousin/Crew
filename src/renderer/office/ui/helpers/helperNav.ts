import { useSyncExternalStore } from 'react';
import { helperKey } from '@shared/helperAgents';

let faceFallback: ((helperId: string) => string | null) | null = null;

export function setHelperFaceFallback(fn: ((helperId: string) => string | null) | null): void {
  faceFallback = fn;
}

let opener: ((id: string) => void) | null = null;

// The App's selection (set once by the window that draws panels).
export function setHelperOpener(fn: ((id: string) => void) | null): void {
  opener = fn;
}

/** Open a helper's own panel */
export function openHelper(leadId: string, helperId: string): void {
  opener?.(helperKey(leadId, helperId));
}

const looks = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

export function setHelperLook(key: string, characterId: string): void {
  if (looks.get(key) === characterId) return;
  looks.set(key, characterId);
  if (looks.size > 400) looks.delete(looks.keys().next().value!);
  version += 1;
  for (const l of listeners) l();
}

export function helperLook(key: string): string | null {
  return looks.get(key) ?? null;
}

export function useHelperLook(key: string): string | null {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  return looks.get(key) ?? null;
}

// The face to show for a helper: the one it wears in the office, else the one it would get (stable
// for its id)
export function useHelperFace(key: string, helperId: string): string | null {
  return useHelperLook(key) ?? faceFallback?.(helperId) ?? null;
}
