import type { TokenUsage } from '../events';
import type { RunOutcome, TurnSummary } from '../runRecord';
import type { AskedCall, TurnFacts } from '../turnFacts';

export type OutcomeClass = 'ok' | 'error' | 'stopped';

export const OUTCOME_TEXT: Readonly<Record<OutcomeClass, string>> = {
  ok: 'Completed',
  error: 'Failed',
  stopped: 'Stopped',
};

/** A turn that is still running has no outcome yet (null) */
export function outcomeClass(outcome: RunOutcome): OutcomeClass | null {
  switch (outcome) {
    case 'running':
      return null;
    case 'done':
      return 'ok';
    case 'error':
    case 'interrupted':
      return 'error';
    default:
      return 'stopped';
  }
}

export interface ModTurn {
  key: string;
  agentId: string;
  turnId: string;
  agentName: string;
  roomId: string | null;
  terminal: boolean;
  startedAt: number;
  endedAt: number | null;
  outcome: RunOutcome;
  durationMs: number;
  usage?: TokenUsage;
  testRuns: number;
  failedTestRuns: number;
  testsLast?: 'passed' | 'failed';
  title?: string;
  error?: string;
  files: number;
  engine?: string;
  model?: string;
  facts?: TurnFacts;
  /** The approval cards the turn answered, as groups (only the history rows know */
  asked?: AskedCall[];
}

export const turnKey = (agentId: string, turnId: string): string => `${agentId}\u0000${turnId}`;

/** A history row (the Run view's list, asked with extras) as a turn */
export function fromSummary(row: TurnSummary): ModTurn {
  const tests = row.extra?.tests;
  return {
    key: turnKey(row.agentId, row.turnId),
    agentId: row.agentId,
    turnId: row.turnId,
    agentName: row.agentName,
    roomId: row.roomId,
    terminal: row.terminal,
    startedAt: row.startedAt,
    endedAt: row.endedAt ?? null,
    outcome: row.outcome,
    durationMs: row.durationMs,
    ...(row.extra?.usage ? { usage: row.extra.usage } : {}),
    testRuns: tests?.runs ?? 0,
    failedTestRuns: tests?.failedRuns ?? 0,
    ...(tests ? { testsLast: tests.last } : {}),
    ...(row.title !== '' ? { title: row.title } : {}),
    ...(row.extra?.error ? { error: row.extra.error } : {}),
    files: row.fileCount,
    ...(row.extra?.engine ? { engine: row.extra.engine } : {}),
    ...(row.extra?.model ? { model: row.extra.model } : {}),
    ...(row.extra?.facts ? { facts: row.extra.facts } : {}),
    ...(row.extra?.asked ? { asked: row.extra.asked } : {}),
  };
}

export interface ArchiveTurn {
  agentId: string;
  turnId: string;
  agentName: string;
  roomId: string | null;
  terminal: boolean;
  startedAt: number;
  endedAt?: number;
  outcome: RunOutcome;
  durationMs: number;
  usage?: TokenUsage;
  testRuns: number;
  failedTestRuns: number;
  files: number;
  engine?: string;
  model?: string;
  facts?: TurnFacts;
}

export function fromArchiveTurn(row: ArchiveTurn): ModTurn {
  return {
    key: turnKey(row.agentId, row.turnId),
    agentId: row.agentId,
    turnId: row.turnId,
    agentName: row.agentName,
    roomId: row.roomId,
    terminal: row.terminal,
    startedAt: row.startedAt,
    endedAt: row.endedAt ?? null,
    outcome: row.outcome,
    durationMs: row.durationMs,
    ...(row.usage ? { usage: row.usage } : {}),
    testRuns: row.testRuns,
    failedTestRuns: row.failedTestRuns,
    files: row.files,
    ...(row.engine ? { engine: row.engine } : {}),
    ...(row.model ? { model: row.model } : {}),
    ...(row.facts ? { facts: row.facts } : {}),
  };
}

export function mergeTurns(history: readonly ModTurn[], archive: readonly ModTurn[]): ModTurn[] {
  const byKey = new Map<string, ModTurn>();
  for (const t of history) byKey.set(t.key, t);
  for (const t of archive) if (!byKey.has(t.key)) byKey.set(t.key, t);
  return [...byKey.values()].sort((a, b) => b.startedAt - a.startedAt);
}

// When the turn finished (its end, or its start for one that never ended)
export const finishedAt = (t: Pick<ModTurn, 'startedAt' | 'endedAt'>): number =>
  t.endedAt ?? t.startedAt;
