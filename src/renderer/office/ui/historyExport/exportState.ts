// whether the history export window is open, what it was opened for

import { useSyncExternalStore } from 'react';
import { EXPORT_FORMATS, type ExportFormat } from '@shared/historyExport/ipc';

export type ExportRange = 'today' | 'week' | 'month';
export const EXPORT_RANGES: readonly { id: ExportRange; label: string; days: number }[] = [
  { id: 'today', label: 'Today', days: 1 },
  { id: 'week', label: 'Last 7 days', days: 7 },
  { id: 'month', label: 'Last 30 days', days: 30 },
];

export type ExportTarget =
  | { scope: 'turn'; agentId: string; turnId: string }
  | { scope: 'agent'; agentId: string }
  | { scope: 'project'; roomId: string | null };

export interface ExportPrefs {
  format: ExportFormat;
  range: ExportRange;
  includeReplies: boolean;
}

export const DEFAULT_PREFS: ExportPrefs = { format: 'png', range: 'week', includeReplies: false };
const PREFS_KEY = 'crew.historyExport.prefs';

/** What was saved, made safe: anything unexpected falls back to the default for that choice */
export function parsePrefs(raw: unknown): ExportPrefs {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    format: EXPORT_FORMATS.find((f) => f.id === o['format'])?.id ?? DEFAULT_PREFS.format,
    range: EXPORT_RANGES.find((r) => r.id === o['range'])?.id ?? DEFAULT_PREFS.range,
    includeReplies: o['includeReplies'] === true,
  };
}

export function loadPrefs(): ExportPrefs {
  try {
    const text = window.localStorage.getItem(PREFS_KEY);
    return parsePrefs(text ? JSON.parse(text) : null);
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(prefs: ExportPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // the choices are a convenience
  }
}

interface ExportOpenState {
  open: boolean;
  target: ExportTarget | null;
  openCount: number;
}

let current: ExportOpenState = { open: false, target: null, openCount: 0 };
const listeners = new Set<() => void>();

function set(next: ExportOpenState): void {
  current = next;
  for (const l of listeners) l();
}

/** Show the export window for a turn, an agent or a project */
export const openHistoryExport = (target: ExportTarget): void =>
  set({ open: true, target, openCount: current.openCount + 1 });

export const closeHistoryExport = (): void => {
  if (current.open) set({ ...current, open: false });
};

export function useHistoryExport(): ExportOpenState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
