import type { TurnEndReason } from '../events';

export type QueueStatus =
  | 'queued'
  | 'waiting'
  | 'scheduled'
  | 'running'
  | 'paused'
  | 'done'
  | 'skipped'
  | 'expired'
  | 'cancelled'
  | 'failed';

export const FINISHED_STATUSES: readonly QueueStatus[] = [
  'done',
  'skipped',
  'expired',
  'cancelled',
  'failed',
];

export const isFinished = (status: QueueStatus): boolean => FINISHED_STATUSES.includes(status);
// Waiting to start (not running, not over).
export const isLive = (status: QueueStatus): boolean => status !== 'running' && !isFinished(status);

export type PrevCondition =
  | 'any'
  | 'succeeded'
  // The turn ended done AND a test command ran and passed.
  | 'tests-passed'
  | 'failed';

export type FailMode = 'skip' | 'pause' | 'wait';

// A window of the day (local hours, may wrap past midnight), or "outside the quiet hours the user
// set"
export type HoursCondition = 'any' | 'outside-quiet' | { start: number; end: number };

export interface AfterCondition {
  agentId: string;
  /** Only when that turn ended without an error */
  requireOk: boolean;
}

export interface QueueConditions {
  prev: PrevCondition;
  after: AfterCondition | null;
  notBefore: number | null;
  presence: boolean;
  hours: HoursCondition;
}

export interface QueueLimits {
  expireAfterMs: number | null;
  // expire at this time (ms since epoch). The earlier of the two wins.
  expireAt: number | null;
  maxTurnMs: number | null;
}

/** how the last turn of an agent ended, as the conditions see it */
export interface TurnFacts {
  turnId: string;
  outcome: TurnEndReason;
  tests: 'passed' | 'failed' | null;
  endedAt: number;
}

export interface AfterState {
  turnId: string | null;
  /** Set when that turn ended */
  ended: TurnFacts | null;
}

/** One queued message */
export interface QueueItem {
  id: string;
  agentId: string;
  text: string;
  createdAt: number;
  status: QueueStatus;
  // The plain words for the list: "Waiting for Mika to finish", "Starts at 14:30"...
  reason: string;
  pinned: boolean;
  order: number;
  conditions: QueueConditions;
  limits: QueueLimits;
  // What to do when a condition does not hold; null = the queue's default.
  onFail: FailMode | null;
  immediate: boolean;
  after: AfterState;
  startedAt: number | null;
  endedAt: number | null;
  turnId: string | null;
  // Time the turn has run (the limit counts this, not the wall clock: a sleeping computer does not
  // eat it)
  ranMs: number;
  /** how the turn ended, once it has */
  outcome: TurnEndReason | null;
  tests: 'passed' | 'failed' | null;
}

export interface QueueConfig {
  paused: boolean;
  pauseReason: PauseReason | null;
  pauseNote: string | null;
  pauseAfterCurrent: boolean;
  stopOnFailure: boolean;
  onFail: FailMode;
  gapMs: number;
}

export type PauseReason =
  'restart' | 'owner' | 'stopped' | 'failure' | 'daily-cap' | 'after-current' | 'condition';

export interface QueueItemOptions {
  conditions: QueueConditions;
  limits: QueueLimits;
  onFail: FailMode | null;
}

// Most items waiting for one agent.
export const MAX_QUEUED_PER_AGENT = 20;
export const MAX_QUEUED_TOTAL = 100;
export const DAILY_QUEUE_TURN_CAP = 60;
export const MAX_QUEUE_TEXT = 50_000;
/** How long a finished item stays in the list */
export const FINISHED_KEEP_MS = 10 * 60 * 1000;
export const FINISHED_KEEP_COUNT = 12;
export const MAX_GAP_MS = 60 * 60 * 1000;
export const MAX_EXPIRE_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_TURN_LIMIT_MS = 12 * 60 * 60 * 1000;
export const MAX_SCHEDULE_AHEAD_MS = 14 * 24 * 60 * 60 * 1000;
export const QUEUE_TICK_MS = 15_000;
/** The beat between a turn ending and the next item starting (the adapter finishes first */
export const QUEUE_START_DELAY_MS = 400;
export const PRESENT_IDLE_MS = 5 * 60 * 1000;

export const DEFAULT_QUEUE_CONFIG: QueueConfig = {
  paused: false,
  pauseReason: null,
  pauseNote: null,
  pauseAfterCurrent: false,
  stopOnFailure: true,
  onFail: 'skip',
  gapMs: 0,
};

export const DEFAULT_CONDITIONS: QueueConditions = {
  prev: 'any',
  after: null,
  notBefore: null,
  presence: false,
  hours: 'any',
};

export const DEFAULT_LIMITS: QueueLimits = { expireAfterMs: null, expireAt: null, maxTurnMs: null };

export const DEFAULT_OPTIONS: QueueItemOptions = {
  conditions: DEFAULT_CONDITIONS,
  limits: DEFAULT_LIMITS,
  onFail: null,
};

// One item as the list draws it.
export interface QueueItemView extends QueueItem {
  armed: boolean;
  startsAt: number | null;
  /** When it expires (ms since epoch), for a countdown; null when it never does */
  expiresAt: number | null;
  afterName: string | null;
}

export interface AgentQueueView {
  agentId: string;
  config: QueueConfig;
  items: QueueItemView[];
  // Items that wait or run (not the finished ones).
  live: number;
  needsResume: number;
}

export interface QueueSnapshot {
  /** Every agent that has an item or a changed setting */
  agents: AgentQueueView[];
  today: { started: number; cap: number };
  // Items waiting in the whole app, and the cap.
  total: { live: number; cap: number };
  at: number;
}

export const EMPTY_SNAPSHOT: QueueSnapshot = {
  agents: [],
  today: { started: 0, cap: DAILY_QUEUE_TURN_CAP },
  total: { live: 0, cap: MAX_QUEUED_TOTAL },
  at: 0,
};
