import { useSyncExternalStore } from 'react';

export interface ProjectIntroState {
  phase: 'playing' | 'ask' | null;
  roomName: string;
  leadId: string | null;
  // The card starts with this text: the sentence the user typed in the one-box start, when it could
  // not be sent.
  initialText?: string;
}

let state: ProjectIntroState = { phase: null, roomName: '', leadId: null };
const listeners = new Set<() => void>();

export function setProjectIntro(next: ProjectIntroState): void {
  state = next;
  for (const l of listeners) l();
}

export const getProjectIntro = (): ProjectIntroState => state;

export const clearProjectIntro = (): void =>
  setProjectIntro({ phase: null, roomName: '', leadId: null });

export function useProjectIntro(): ProjectIntroState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
