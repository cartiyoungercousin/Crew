import type { TurnSummary } from '@shared/runRecord';
import type { RunQuery } from '@shared/runSearch';

export function fetchTurns(query: RunQuery): Promise<TurnSummary[]> {
  return window.crew.listRuns(query);
}
