import { IssueList, isId, isRecord, type Validated } from './geometry';

export const CURRENCIES = ['beans', 'stars'] as const;
export type Currency = (typeof CURRENCIES)[number];

export interface Money {
  currency: Currency;
  amount: number;
}

export type Wallet = Record<Currency, number>;

export const EMPTY_WALLET: Wallet = { beans: 0, stars: 0 };

/** Why Beans moved. Earn reasons are listed in EARN_REASONS; the rest spend. */
export const LEDGER_REASONS = [
  'turn_done',
  'review_accepted',
  'tests_green',
  'approval_quick',
  'handoff_delivered',
  'workflow_done',
  'daily_first',
  'achievement',
  'purchase',
  'tier_upgrade',
  'room_expansion',
  'refund',
] as const;
export type LedgerReason = (typeof LEDGER_REASONS)[number];

export const EARN_REASONS: readonly LedgerReason[] = [
  'turn_done',
  'review_accepted',
  'tests_green',
  'approval_quick',
  'handoff_delivered',
  'workflow_done',
  'daily_first',
  'achievement',
];
// Positive entries that are not earnings: they never count toward the day's earned total or
// achievements.
export const CREDIT_REASONS: readonly LedgerReason[] = ['refund'];
export const WORK_REASONS: readonly LedgerReason[] = [
  'turn_done',
  'review_accepted',
  'tests_green',
  'approval_quick',
  'handoff_delivered',
  'workflow_done',
];

export interface BreakdownLine {
  // Short label for the receipt log ("Done", "3 files", "Comfort +12%").
  label: string;
  amount: number;
}

export interface LedgerEntry {
  id: string;
  ts: number;
  day: string;
  agentId: string | null;
  currency: Currency;
  amount: number;
  reason: LedgerReason;
  sourceKey: string;
  /** Ids that explain the row: turn id, review id, handoff id, run id, item id.. */
  sourceIds: string[];
  breakdown: BreakdownLine[];
}

export const RULES = {
  turnDone: 10,
  perFileWritten: 2,
  maxFilesCounted: 10,
  perCommandOk: 1,
  maxCommandsCounted: 5,
  reviewAccepted: 25,
  testsGreen: 15,
  approvalQuick: 2,
  approvalQuickWindowMs: 30_000,
  approvalDailyCap: 40,
  handoffDelivered: 5,
  workflowDone: 20,
  dailyFirst: 10,
  streakStep: 5,
  streakMaxExtra: 50,
  softCapTurns: 60,
  comfortBonusMax: 0.2,
  comfortPerBonusPoint: 500,
} as const;

export function sourceKey(reason: LedgerReason, parts: { agentId?: string; id: string }): string {
  return parts.agentId ? `${reason}:${parts.agentId}:${parts.id}` : `${reason}:${parts.id}`;
}

/** Local calendar day for a timestamp */
export function dayKey(ts: number, offsetMinutes: number): string {
  const d = new Date(ts + offsetMinutes * 60_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

// The Comfort multiplier: 1 + min(0.20, comfort / 500).
export function comfortMultiplier(comfort: number): number {
  const c = Math.max(0, Number.isFinite(comfort) ? comfort : 0);
  return 1 + Math.min(RULES.comfortBonusMax, c / RULES.comfortPerBonusPoint);
}

export function withComfort(lines: BreakdownLine[], comfort: number): BreakdownLine[] {
  const base = lines.reduce((s, l) => s + l.amount, 0);
  const mult = comfortMultiplier(comfort);
  const bonus = Math.floor(base * mult + 1e-9) - base;
  if (bonus <= 0) return lines;
  return [...lines, { label: `Comfort +${Math.round((mult - 1) * 100)}%`, amount: bonus }];
}

export function total(lines: readonly BreakdownLine[]): number {
  return lines.reduce((s, l) => s + l.amount, 0);
}

export interface TurnFacts {
  reason: 'done' | 'error' | 'denied' | 'stopped';
  topLevel: boolean;
  // Distinct paths with a file_write in the turn.
  distinctFilesWritten: number;
  commandsOk: number;
  doneTurnsToday: number;
}

export function turnReward(f: TurnFacts): BreakdownLine[] {
  if (f.reason !== 'done' || !f.topLevel) return [];
  const files = Math.min(RULES.maxFilesCounted, Math.max(0, Math.floor(f.distinctFilesWritten)));
  const cmds = Math.min(RULES.maxCommandsCounted, Math.max(0, Math.floor(f.commandsOk)));
  const lines: BreakdownLine[] = [{ label: 'Done', amount: RULES.turnDone }];
  if (files > 0)
    lines.push({
      label: `${files} file${files === 1 ? '' : 's'}`,
      amount: files * RULES.perFileWritten,
    });
  if (cmds > 0)
    lines.push({
      label: `${cmds} command${cmds === 1 ? '' : 's'}`,
      amount: cmds * RULES.perCommandOk,
    });
  if (f.doneTurnsToday >= RULES.softCapTurns) {
    const sum = total(lines);
    lines.push({ label: 'Busy day (half)', amount: -(sum - Math.floor(sum / 2)) });
  }
  return lines;
}

export interface StreakState {
  lastDay: string | null;
  days: number;
}

export function dailyFirst(
  state: StreakState,
  today: string,
): { lines: BreakdownLine[]; next: StreakState } | null {
  if (state.lastDay === today) return null;
  const gap = state.lastDay ? daysBetween(state.lastDay, today) : Infinity;
  const days = gap === 1 ? state.days + 1 : 1;
  const extra = Math.min(RULES.streakMaxExtra, (days - 1) * RULES.streakStep);
  const lines: BreakdownLine[] = [{ label: 'First task today', amount: RULES.dailyFirst }];
  if (extra > 0) lines.push({ label: `${days}-day streak`, amount: extra });
  return { lines, next: { lastDay: today, days } };
}

export function approvalReward(answeredAfterMs: number, earnedToday: number): BreakdownLine[] {
  if (!(answeredAfterMs >= 0) || answeredAfterMs > RULES.approvalQuickWindowMs) return [];
  if (earnedToday + RULES.approvalQuick > RULES.approvalDailyCap) return [];
  return [{ label: 'Quick answer', amount: RULES.approvalQuick }];
}

export function testsGreenReward(
  previousPassed: boolean | null,
  nowPassed: boolean,
): BreakdownLine[] {
  return previousPassed === false && nowPassed
    ? [{ label: 'Tests green', amount: RULES.testsGreen }]
    : [];
}

export function reviewAcceptedReward(): BreakdownLine[] {
  return [{ label: 'Review accepted', amount: RULES.reviewAccepted }];
}

export function handoffReward(
  kind: 'owner' | 'file' | 'workflow',
  status: string,
): BreakdownLine[] {
  return kind !== 'file' && status === 'started'
    ? [{ label: 'Handoff', amount: RULES.handoffDelivered }]
    : [];
}

export function workflowReward(status: string): BreakdownLine[] {
  return status === 'done' ? [{ label: 'Workflow done', amount: RULES.workflowDone }] : [];
}

export function canAfford(wallet: Wallet, price: Money): boolean {
  return (
    Number.isInteger(price.amount) && price.amount >= 0 && wallet[price.currency] >= price.amount
  );
}

export function applyEntry(
  wallet: Wallet,
  entry: Pick<LedgerEntry, 'currency' | 'amount'>,
): Wallet {
  return { ...wallet, [entry.currency]: wallet[entry.currency] + entry.amount };
}

// The wallet a ledger adds up to (the wallet table is a cache of this; a test checks they agree).
export function walletFromLedger(
  entries: readonly Pick<LedgerEntry, 'currency' | 'amount'>[],
): Wallet {
  return entries.reduce<Wallet>((w, e) => applyEntry(w, e), { ...EMPTY_WALLET });
}

export function validateLedgerEntry(input: unknown): Validated<LedgerEntry> {
  const issues = new IssueList();
  if (!isRecord(input)) {
    issues.add('', 'must be an object');
    return issues.result(input as unknown as LedgerEntry);
  }
  const e = input as unknown as LedgerEntry;
  if (typeof e.id !== 'string' || e.id.length === 0) issues.add('id', 'required');
  if (!Number.isInteger(e.ts) || e.ts <= 0) issues.add('ts', 'must be ms since epoch');
  if (typeof e.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.day))
    issues.add('day', 'YYYY-MM-DD');
  if (e.agentId !== null && !isId(e.agentId)) issues.add('agentId', 'id or null');
  if (!CURRENCIES.includes(e.currency)) issues.add('currency', 'unknown currency');
  if (!Number.isInteger(e.amount) || e.amount === 0) issues.add('amount', 'non-zero whole number');
  if (!LEDGER_REASONS.includes(e.reason)) issues.add('reason', 'unknown reason');
  else if (
    EARN_REASONS.includes(e.reason) || CREDIT_REASONS.includes(e.reason)
      ? e.amount < 0
      : e.amount > 0
  ) {
    issues.add(
      'amount',
      EARN_REASONS.includes(e.reason) || CREDIT_REASONS.includes(e.reason)
        ? 'earnings and refunds are positive'
        : 'spending is negative',
    );
  }
  if (typeof e.sourceKey !== 'string' || !e.sourceKey.startsWith(`${e.reason}:`)) {
    issues.add('sourceKey', 'must start with the reason');
  }
  if (!Array.isArray(e.sourceIds) || !e.sourceIds.every((s) => typeof s === 'string'))
    issues.add('sourceIds', 'strings');
  if (!Array.isArray(e.breakdown)) issues.add('breakdown', 'must be an array');
  else if (e.breakdown.reduce((s, l) => s + (l?.amount ?? NaN), 0) !== e.amount) {
    issues.add('breakdown', 'lines must add up to the amount');
  }
  return issues.result(e);
}

/** Lifetime and today counters EconomyService keeps (table home_counters) */
export interface Counters {
  agentsHired: number;
  handoffs: number;
  workflowsDone: number;
  reviewsAccepted: number;
  doneTurns: number;
  greenFixes: number;
  maxAgentsAtOnce: number;
  nightOwl: boolean;
  maxComfort: number;
  tokens: number;
  /** the longest run of days in a row with a finished task */
  bestStreak: number;
  approvalsAnswered: number;
  deliverables: number;
  /** The most agents with a turn running at the same moment */
  maxWorkingAtOnce: number;
}

export const EMPTY_COUNTERS: Counters = {
  agentsHired: 0,
  handoffs: 0,
  workflowsDone: 0,
  reviewsAccepted: 0,
  doneTurns: 0,
  greenFixes: 0,
  maxAgentsAtOnce: 0,
  nightOwl: false,
  maxComfort: 0,
  tokens: 0,
  bestStreak: 0,
  approvalsAnswered: 0,
  deliverables: 0,
  maxWorkingAtOnce: 0,
};

export interface AchievementProgress {
  value: number;
  goal: number;
  /** Plural noun for the sentence: "tokens", "tasks", "days" */
  unit: string;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  reward: number;
  icon: string;
  earned(c: Counters): boolean;
  progress?: (c: Counters) => AchievementProgress;
}

type NumericCounter = {
  [K in keyof Counters]: Counters[K] extends number ? K : never;
}[keyof Counters];

function reaches(
  id: string,
  title: string,
  description: string,
  reward: number,
  icon: string,
  counter: NumericCounter,
  goal: number,
  unit: string,
): Achievement {
  return {
    id,
    title,
    description,
    reward,
    icon,
    earned: (c) => c[counter] >= goal,
    progress: (c) => ({ value: Math.min(goal, c[counter]), goal, unit }),
  };
}

export const TOKEN_MILESTONES = [
  { id: 'tokens-100k', goal: 100_000, title: 'First sip', reward: 25, name: '100k' },
  { id: 'tokens-1m', goal: 1_000_000, title: 'Warmed up', reward: 50, name: '1 million' },
  { id: 'tokens-10m', goal: 10_000_000, title: 'Full pot', reward: 100, name: '10 million' },
  { id: 'tokens-100m', goal: 100_000_000, title: 'Roastery', reward: 250, name: '100 million' },
  { id: 'tokens-1b', goal: 1_000_000_000, title: 'Plantation', reward: 500, name: 'a billion' },
] as const;

export const ACHIEVEMENTS: readonly Achievement[] = [
  reaches(
    'first-hire',
    'First hire',
    'Add your first agent.',
    50,
    'hire',
    'agentsHired',
    1,
    'hires',
  ),
  reaches(
    'first-handoff',
    'Pass it on',
    'Finish your first handoff.',
    50,
    'handoff',
    'handoffs',
    1,
    'handoffs',
  ),
  reaches(
    'first-workflow',
    'Assembly line',
    'Complete a workflow run.',
    100,
    'workflow',
    'workflowsDone',
    1,
    'workflow runs',
  ),
  reaches(
    'first-review',
    'Looks good',
    'Accept your first review.',
    50,
    'review',
    'reviewsAccepted',
    1,
    'reviews',
  ),
  reaches('tasks-10', 'Getting going', 'Finish 10 tasks.', 50, 'tasks10', 'doneTurns', 10, 'tasks'),
  reaches('tasks-100', 'Regular', 'Finish 100 tasks.', 150, 'tasks100', 'doneTurns', 100, 'tasks'),
  reaches('tasks-500', 'Fixture', 'Finish 500 tasks.', 250, 'tasks100', 'doneTurns', 500, 'tasks'),
  reaches(
    'tasks-1000',
    'Institution',
    'Finish 1,000 tasks.',
    500,
    'tasks1000',
    'doneTurns',
    1000,
    'tasks',
  ),
  {
    id: 'night-owl',
    title: 'Night owl',
    description: 'Finish a task after midnight.',
    reward: 50,
    icon: 'owl',
    earned: (c) => c.nightOwl,
  },
  {
    id: 'tidy-desk', // the id stays so earned rows survive the rename
    title: 'Cozy home',
    description: 'Reach Comfort 100.',
    reward: 100,
    icon: 'heart',
    earned: (c) => c.maxComfort >= 100,
    progress: (c) => ({ value: Math.min(100, c.maxComfort), goal: 100, unit: 'Comfort' }),
  },
  reaches(
    'growing-team',
    'Growing team',
    'Have 4 agents at once.',
    75,
    'hire',
    'maxAgentsAtOnce',
    4,
    'agents',
  ),
  reaches(
    'full-house',
    'Full house',
    'Have 8 agents at once.',
    200,
    'house',
    'maxAgentsAtOnce',
    8,
    'agents',
  ),
  reaches(
    'in-parallel',
    'In parallel',
    'Have 3 agents working at the same moment.',
    75,
    'workflow',
    'maxWorkingAtOnce',
    3,
    'agents',
  ),
  reaches(
    'green-streak',
    'Green streak',
    'Fix failing tests 5 times.',
    150,
    'green',
    'greenFixes',
    5,
    'fixes',
  ),
  reaches(
    'first-approval',
    'Your call',
    'Answer an agent’s request from a card.',
    25,
    'review',
    'approvalsAnswered',
    1,
    'answers',
  ),
  reaches(
    'approvals-25',
    'Steady hand',
    'Answer 25 requests from agents.',
    75,
    'review',
    'approvalsAnswered',
    25,
    'answers',
  ),
  reaches(
    'first-deliverable',
    'Something to show',
    'Get your first deliverable from an agent.',
    50,
    'workflow',
    'deliverables',
    1,
    'deliverables',
  ),
  reaches(
    'deliverables-10',
    'Portfolio',
    'Collect 10 deliverables.',
    100,
    'tasks100',
    'deliverables',
    10,
    'deliverables',
  ),
  reaches(
    'streak-3',
    'Three in a row',
    'Finish a task 3 days in a row.',
    30,
    'owl',
    'bestStreak',
    3,
    'days',
  ),
  reaches(
    'streak-7',
    'A full week',
    'Finish a task 7 days in a row.',
    75,
    'owl',
    'bestStreak',
    7,
    'days',
  ),
  reaches(
    'streak-30',
    'Habit',
    'Finish a task 30 days in a row.',
    300,
    'trophy',
    'bestStreak',
    30,
    'days',
  ),
  ...TOKEN_MILESTONES.map((m) =>
    reaches(
      m.id,
      m.title,
      `Use ${m.name} tokens across all your agents.`,
      m.reward,
      'coffee',
      'tokens',
      m.goal,
      'tokens',
    ),
  ),
];

export const DAILY_GOAL = {
  id: 'daily-goal',
  title: 'Daily goal',
  description: 'Finish 5 tasks today.',
  goal: 5,
  reward: 15,
  icon: 'tasks10',
} as const;

export function dailyGoalReward(doneTurnsToday: number): BreakdownLine[] {
  return doneTurnsToday >= DAILY_GOAL.goal
    ? [{ label: DAILY_GOAL.title, amount: DAILY_GOAL.reward }]
    : [];
}

// Achievements the counters have reached that are not in `have` yet.
export function newAchievements(c: Counters, have: ReadonlySet<string>): Achievement[] {
  return ACHIEVEMENTS.filter((a) => !have.has(a.id) && a.earned(c));
}

export const HOUSE_ONLY_ACHIEVEMENTS: ReadonlySet<string> = new Set(['tidy-desk']);

export const offeredAchievements = (
  houseEnabled: boolean,
): readonly (typeof ACHIEVEMENTS)[number][] =>
  ACHIEVEMENTS.filter((a) => houseEnabled || !HOUSE_ONLY_ACHIEVEMENTS.has(a.id));
