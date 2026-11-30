// The one read the Modules view adds to main

import type { ArchiveTurn } from './turns';

export const MODULES_IPC = {
  turns: 'modules:turns',
} as const;

export const MODULES_MAX_DAYS = 90;
export const MODULES_TURN_CAP = 20_000;

export interface ModulesTurnsRequest {
  /** how many local days back (today included) */
  days: number;
}

export function parseModulesTurnsRequest(raw: unknown): ModulesTurnsRequest {
  const days =
    typeof raw === 'object' && raw !== null ? (raw as { days?: unknown }).days : undefined;
  if (typeof days !== 'number' || !Number.isFinite(days)) return { days: 30 };
  return { days: Math.min(MODULES_MAX_DAYS, Math.max(1, Math.floor(days))) };
}

export interface ModulesTurnsAnswer {
  turns: ArchiveTurn[];
  cut: boolean;
}

export interface ModulesApi {
  /** Finished turns of the last N days from the lifetime archive (read only) */
  turns(request?: ModulesTurnsRequest): Promise<ModulesTurnsAnswer | null>;
}
