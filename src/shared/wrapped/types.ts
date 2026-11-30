import type { TokenUsage } from '../events';
import type { RunOutcome } from '../runRecord';
import type { TurnFacts } from '../turnFacts';

export const WRAPPED_PERIODS = ['week', 'month', 'all'] as const;
export type WrappedPeriod = (typeof WRAPPED_PERIODS)[number];

export const PERIOD_LABEL: Readonly<Record<WrappedPeriod, string>> = {
  week: 'This week',
  month: 'This month',
  all: 'All time',
};

/** What one recorded turn adds to the totals (folded from the Run view's record, see fold.ts) */
export interface WrappedTurnRow {
  agentId: string;
  agentName: string;
  roomId: string | null;
  terminal: boolean;
  startedAt: number;
  endedAt?: number;
  outcome: RunOutcome;
  durationMs: number;
  // What the CLI reported, or for a terminal session what its transcript says the prompt cost
  usage?: TokenUsage;
  /** The files the turn changed (each once; at most 60 are recorded per turn) */
  files: readonly string[];
  approvals: number;
  testRuns: number;
  failedTestRuns: number;
  engine?: string;
  model?: string;
  // How the work went, as numbers (shared/turnFacts.ts). Missing in rows kept before it existed.
  facts?: TurnFacts;
}

export interface WrappedInputs {
  turns: readonly WrappedTurnRow[];
  beansByDay: Readonly<Record<string, number>>;
  // When each achievement was earned (ms).
  achievementTimes: readonly number[];
  roomLevels: Readonly<Record<string, number>>;
  historyFull: boolean;
}

export interface WrappedOptions {
  /** "Now" in ms; the clock lives with the caller */
  now: number;
  // 0 = Sunday ... 6 = Saturday. Default 1 (Monday).
  weekStartsOn?: number;
  roomId?: string | null;
}

export interface WrappedTokens {
  total: number;
  // New input plus cache writes (the part that was not read from the cache).
  input: number;
  output: number;
  cacheRead: number;
  measured: number;
  turns: number;
}

export interface WrappedStats {
  period: WrappedPeriod;
  roomId: string | null;
  from: number;
  to: number;
  partial: boolean;
  turns: number;
  tokens: WrappedTokens | null;
  agentMs: number;
  agents: number;
  projects: number;
  files: number;
  tests: { runs: number; passed: number; failed: number } | null;
  approvals: number;
  busiestDay: { day: string; turns: number } | null;
  busiestHour: { hour: number; turns: number } | null;
  /** Consecutive days with a finished turn; 0 when the longest run is a single day */
  streakDays: number;
  daysActive: number;
  topAgent: {
    agentId: string;
    name: string;
    turns: number;
    tokens: number | null;
    terminal: boolean;
  } | null;
  activity: { day: string; turns: number; future: boolean }[];
  // Null when nothing was earned, or when a room is picked (Beans belong to the user, not to a
  // room).
  beans: number | null;
  achievements: number | null;
  roomLevel: number | null;
}

// What a special card can be earned by: facts of the whole history, every room (cards.ts).
export interface WrappedFeats {
  streakDays: number;
  busiestDayTurns: number;
  approvals: number;
  testsPassed: number;
  agents: number;
  projects: number;
  agentMs: number;
  days: number;
}

export interface WrappedBundle {
  generatedAt: number;
  week: WrappedStats;
  month: WrappedStats;
  all: WrappedStats;
  allTokens: number;
  // The same whole history, as what the special cards are earned by.
  feats: WrappedFeats;
}
