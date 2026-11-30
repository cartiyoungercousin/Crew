import { useSyncExternalStore } from 'react';
import {
  DEFAULT_SHARE_FORMAT,
  parseShareFormat,
  type ShareFormatId,
} from '@shared/wrapped/formats';
import { WRAPPED_CARDS } from '@shared/wrapped/cards';
import { WRAPPED_PERIODS, type WrappedPeriod } from '@shared/wrapped/types';

export type CardTheme = 'dark' | 'light';
export type CardFormat = ShareFormatId;

export interface WrappedPrefs {
  period: WrappedPeriod;
  theme: CardTheme;
  format: CardFormat;
  hideNames: boolean;
  /** the id of the card the user picked (shared/wrapped/cards.ts) */
  card: string | null;
  // The cards the user has already been shown as theirs, so a new one is marked once; null = never
  // looked
  seenCards: readonly string[] | null;
}

export const DEFAULT_PREFS: WrappedPrefs = {
  period: 'week',
  theme: 'dark',
  format: DEFAULT_SHARE_FORMAT,
  hideNames: false,
  card: null,
  seenCards: null,
};
const PREFS_KEY = 'crew.wrapped.prefs';

export function parsePrefs(raw: unknown): WrappedPrefs {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const period = WRAPPED_PERIODS.find((p) => p === o['period']) ?? DEFAULT_PREFS.period;
  const theme: CardTheme = o['theme'] === 'light' ? 'light' : 'dark';
  const format = parseShareFormat(o['format']);
  const card = WRAPPED_CARDS.find((c) => c.id === o['card'])?.id ?? null;
  const seen = o['seenCards'];
  const seenCards = Array.isArray(seen)
    ? WRAPPED_CARDS.map((c) => c.id).filter((id) => seen.includes(id))
    : null;
  return { period, theme, format, hideNames: o['hideNames'] === true, card, seenCards };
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
