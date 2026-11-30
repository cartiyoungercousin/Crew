import { useSyncExternalStore } from 'react';
import {
  DEFAULT_SHARE_FORMAT,
  parseShareFormat,
  type ShareFormatId,
} from '@shared/wrapped/formats';
import { WRAPPED_PERIODS, type WrappedPeriod } from '@shared/wrapped/types';

export type CardTheme = 'dark' | 'light';
export type CardFormat = ShareFormatId;

export interface WrappedPrefs {
  period: WrappedPeriod;
  theme: CardTheme;
  format: CardFormat;
  hideNames: boolean;
}

export const DEFAULT_PREFS: WrappedPrefs = {
  period: 'week',
  theme: 'dark',
  format: DEFAULT_SHARE_FORMAT,
  hideNames: false,
};
const PREFS_KEY = 'crew.wrapped.prefs';

/** What was saved, made safe: anything unexpected falls back to the default for that choice */
export function parsePrefs(raw: unknown): WrappedPrefs {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const period = WRAPPED_PERIODS.find((p) => p === o['period']) ?? DEFAULT_PREFS.period;
  const theme: CardTheme = o['theme'] === 'light' ? 'light' : 'dark';
  const format = parseShareFormat(o['format']);
  return { period, theme, format, hideNames: o['hideNames'] === true };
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
