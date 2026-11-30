// The handoff the user is about to confirm

import { useSyncExternalStore } from 'react';

export interface DraftFile {
  // Absolute path of the dropped file (from webUtils.getPathForFile).
  path: string;
  name: string;
  size: number;
}

export interface HandoffDraft {
  fromId: string | null;
  toId: string;
  content: string;
  file?: DraftFile;
}

let current: HandoffDraft | null = null;
const listeners = new Set<() => void>();

function set(next: HandoffDraft | null): void {
  current = next;
  for (const l of listeners) l();
}

export function openHandoff(draft: HandoffDraft): void {
  set(draft);
}

export function closeHandoff(): void {
  set(null);
}

export function useHandoffDraft(): HandoffDraft | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
