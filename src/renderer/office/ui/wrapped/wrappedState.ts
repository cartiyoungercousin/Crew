import { useSyncExternalStore } from 'react';
import { WRAPPED_PERIODS, type WrappedPeriod } from '@shared/wrapped/types';

export type CardTheme = 'dark' | 'light';
export type CardFormat = 'landscape' | 'portrait';

export interface WrappedPrefs {
  period: WrappedPeriod;
  theme: CardTheme;
  format: CardFormat;
}

export const DEFAULT_PREFS: WrappedPrefs = { period: 'week', theme: 'dark', format: 'landscape' };
const PREFS_KEY = 'crew.wrapped.prefs';

export function parsePrefs(raw: unknown): WrappedPrefs {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const period = WRAPPED_PERIODS.find((p) => p === o['period']) ?? DEFAULT_PREFS.period;
  const theme: CardTheme = o['theme'] === 'light' ? 'light' : 'dark';
  const format: CardFormat = o['format'] === 'portrait' ? 'portrait' : 'landscape';
  return { period, theme, format };
}

export function loadPrefs(): WrappedPrefs {
  try {
    const text = window.localStorage.getItem(PREFS_KEY);
    return parsePrefs(text ? JSON.parse(text) : null);
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(prefs: WrappedPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // the choices are a convenience
  }
}

interface WrappedOpenState {
  open: boolean;
  openCount: number;
}

let current: WrappedOpenState = { open: false, openCount: 0 };
const listeners = new Set<() => void>();

function set(next: WrappedOpenState): void {
  current = next;
  for (const l of listeners) l();
}

export const openWrapped = (): void => {
  if (!current.open) set({ open: true, openCount: current.openCount + 1 });
};
export const closeWrapped = (): void => {
  if (current.open) set({ ...current, open: false });
};

export function useWrapped(): WrappedOpenState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
