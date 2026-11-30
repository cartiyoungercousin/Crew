import type { TurnEndReason } from '../events';
import type { LimitResumeFact } from './model';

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
export const isLive = (status: QueueStatus): boolean => status !== 'running' && !isFinished(status);

/** What the previous turn of the agent must have been like */
export type PrevCondition =
  | 'any'
  | 'succeeded'
  /** The turn ended done AND a test command ran and passed */
  | 'tests-passed'
  | 'failed';

export type FailMode = 'skip' | 'pause' | 'wait';

// A window of the day (local hours, may wrap past midnight), or "outside the quiet hours the user
// set".
export type HoursCondition = 'any' | 'outside-quiet' | { start: number; end: number };

export interface AfterCondition {
  agentId: string;
  requireOk: boolean;
}

export interface QueueConditions {
  prev: PrevCondition;
  after: AfterCondition | null;
  // Not before this time (ms since epoch).
  notBefore: number | null;
  presence: boolean;
  hours: HoursCondition;
}

export interface QueueLimits {
  // Expire when it has not started within this long (from when it was queued, or from `notBefore`
  // if later)
  expireAfterMs: number | null;
  expireAt: number | null;
  // Stop its turn when it has run this long.
  maxTurnMs: number | null;
}

export interface TurnFacts {
  turnId: string;
  outcome: TurnEndReason;
  tests: 'passed' | 'failed' | null;
  endedAt: number;
}

export interface AfterState {
  turnId: string | null;
  ended: TurnFacts | null;
}

export interface QueueItem {
  id: string;
  agentId: string;
  text: string;
  createdAt: number;
  status: QueueStatus;
  reason: string;
  pinned: boolean;
  order: number;
  conditions: QueueConditions;
  limits: QueueLimits;
  onFail: FailMode | null;
  immediate: boolean;
  after: AfterState;
  startedAt: number | null;
  endedAt: number | null;
  turnId: string | null;
  ranMs: number;
  // How the turn ended, once it has.
  outcome: TurnEndReason | null;
  tests: 'passed' | 'failed' | null;
}

// the queue-wide choices of one agent.
export interface QueueConfig {
  paused: boolean;
  /** Why it is paused: shown as one calm line */
  pauseReason: PauseReason | null;
  pauseNote: string | null;
  /** Pause when the item that is running now has finished */
  pauseAfterCurrent: boolean;
  stopOnFailure: boolean;
  // The default for items with no choice of their own.
  onFail: FailMode;
  // Wait this long after a queued turn before the next one starts.
  gapMs: number;
}

export type PauseReason =
  'restart' | 'owner' | 'stopped' | 'failure' | 'daily-cap' | 'after-current' | 'condition';

export interface QueueItemOptions {
  conditions: QueueConditions;
  limits: QueueLimits;
  onFail: FailMode | null;
}

export const MAX_QUEUED_PER_AGENT = 20;
export const MAX_QUEUED_TOTAL = 100;
export const DAILY_QUEUE_TURN_CAP = 60;
/** Longest message (the same as a direct send) */
export const MAX_QUEUE_TEXT = 50_000;
export const FINISHED_KEEP_MS = 10 * 60 * 1000;
export const FINISHED_KEEP_COUNT = 12;
// Longest gap between items, longest expiry and longest turn limit the user can set.
export const MAX_GAP_MS = 60 * 60 * 1000;
export const MAX_EXPIRE_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_TURN_LIMIT_MS = 12 * 60 * 60 * 1000;
export const MAX_SCHEDULE_AHEAD_MS = 14 * 24 * 60 * 60 * 1000;
export const QUEUE_TICK_MS = 15_000;
export const QUEUE_START_DELAY_MS = 400;
// The user counts as present when the system has been idle for less than this.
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

export interface QueueItemView extends QueueItem {
  /** True while main holds this item's ticket (it can start without a click) */
  armed: boolean;
  startsAt: number | null;
  expiresAt: number | null;
  afterName: string | null;
}

export interface AgentQueueView {
  agentId: string;
  config: QueueConfig;
  items: QueueItemView[];
  live: number;
  needsResume: number;
  heldByClaude: boolean;
}

export interface QueueSnapshot {
  agents: AgentQueueView[];
  today: { started: number; cap: number };
  /** items waiting in the whole app, and the cap */
  total: { live: number; cap: number };
  limitResumes: LimitResumeFact[];
  at: number;
}

export const EMPTY_SNAPSHOT: QueueSnapshot = {
  agents: [],
  today: { started: 0, cap: DAILY_QUEUE_TURN_CAP },
  total: { live: 0, cap: MAX_QUEUED_TOTAL },
  limitResumes: [],
  at: 0,
};
