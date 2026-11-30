// Run history and replay (Workflows v2 A6): persisted runs with filters, and the recorded events of
// a run

import type { RunKind, Step, WorkflowRunStatus } from './workflow';

export type RunEventType =
  | 'run_started'
  | 'step_started'
  | 'step_finished'
  | 'handoff'
  | 'turn_started'
  | 'check'
  | 'condition'
  | 'loop_lap'
  | 'gate_opened'
  | 'gate_decided'
  | 'notify'
  | 'paused'
  | 'resumed'
  | 'budget'
  | 'guard'
  | 'run_finished';

export type RunEventData = Record<string, string | number | boolean | null>;

export interface RunEvent {
  seq: number;
  ts: number;
  type: RunEventType;
  stepId: string | null;
  data: RunEventData;
}

export interface RunSummary {
  id: string;
  workflowId: string;
  workflowName: string;
  status: WorkflowRunStatus;
  kind: RunKind;
  grantId: string | null;
  triggerEventId: string | null;
  input: string;
  startedAt: number;
  finishedAt: number | null;
  durationMs: number | null;
  turnsUsed: number;
  worstCaseTurns: number;
  error: string | null;
}

export interface RunHistoryFilter {
  workflowId?: string;
  statuses?: WorkflowRunStatus[];
  kind?: RunKind;
  // ms since epoch, inclusive / exclusive.
  since?: number;
  until?: number;
  limit?: number;
  offset?: number;
}

export const MAX_HISTORY_PAGE = 200;
export const DEFAULT_HISTORY_PAGE = 50;

export interface RunReplay {
  run: RunSummary;
  events: RunEvent[];
  turnsToReplay: 0;
  // The steps the run executed, so the board can draw the cards of a run whose workflow was edited
  // since.
  steps?: Step[];
}

export type ReplayResult = { ok: true; replay: RunReplay } | { ok: false; error: string };

export function parseHistoryFilter(raw: unknown): RunHistoryFilter {
  if (typeof raw !== 'object' || raw === null) return { limit: DEFAULT_HISTORY_PAGE };
  const r = raw as Record<string, unknown>;
  const num = (v: unknown): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  const statuses = Array.isArray(r.statuses)
    ? r.statuses.filter((s): s is WorkflowRunStatus =>
        ['running', 'paused', 'done', 'stopped'].includes(String(s)),
      )
    : undefined;
  const limit = Math.min(
    MAX_HISTORY_PAGE,
    Math.max(1, Math.floor(num(r.limit) ?? DEFAULT_HISTORY_PAGE)),
  );
  return {
    ...(typeof r.workflowId === 'string' && r.workflowId !== ''
      ? { workflowId: r.workflowId.slice(0, 100) }
      : {}),
    ...(statuses && statuses.length > 0 ? { statuses } : {}),
    ...(r.kind === 'manual' || r.kind === 'armed' ? { kind: r.kind } : {}),
    ...(num(r.since) !== undefined ? { since: num(r.since)! } : {}),
    ...(num(r.until) !== undefined ? { until: num(r.until)! } : {}),
    limit,
    offset: Math.max(0, Math.floor(num(r.offset) ?? 0)),
  };
}
