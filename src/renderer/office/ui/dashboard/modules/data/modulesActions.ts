// The only two calls the Modules view makes to main, both READS of what was recorded

import type { ModulesTurnsAnswer } from '@shared/dashModules/ipc';
import type { TurnSummary } from '@shared/runRecord';
import type { RunQuery } from '@shared/runSearch';

export function fetchHistory(query: RunQuery): Promise<TurnSummary[]> {
  return window.crew.listRuns(query);
}

export function fetchArchive(days: number): Promise<ModulesTurnsAnswer | null> {
  return window.crew.modules.turns({ days });
}
