import { useSyncExternalStore } from 'react';

export interface HireNotice {
  id: number;
  text: string;
}

let current: HireNotice | null = null;
let counter = 0;
const listeners = new Set<() => void>();

function set(next: HireNotice | null): void {
  current = next;
  for (const l of listeners) l();
}

export function showHireNotice(text: string | undefined): void {
  const clean = text?.trim() ?? '';
  set(clean === '' ? current : { id: ++counter, text: clean });
}

export const clearHireNotice = (): void => set(null);

export function useHireNotice(): HireNotice | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

export const HIRE_NOTICE_MS = 9000;
