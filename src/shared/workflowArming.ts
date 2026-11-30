// Arming (Workflows v2, SPEC amendment)

import { matchesGlob } from './workflowFacts';
import type { Trigger, TriggerFacts, TriggerKind } from './workflowTriggers';
import type { QuietHours } from './workflow';

export const PER_RUN_BUDGET_CAP = 20;
export const PER_DAY_BUDGET_CAP = 100;
export const DEFAULT_GLOBAL_DAILY_CAP = 40;
export const MAX_GLOBAL_DAILY_CAP = 100;
export const MIN_ARMED_RUN_GAP_MS = 60_000;
// Armed runs per workflow per day, even when they use no turns (a zero-turn watch cannot spam).
export const MAX_ARMED_RUNS_PER_DAY = 100;
// A scheduled slot that is later than this when the app notices it is "missed" and never fires.
export const SCHEDULE_GRACE_MS = 90_000;

export type GrantStatus = 'armed' | 'snoozed' | 'disarmed';
export type SnoozeReason = 'restart' | 'paused';

export interface ArmGrant {
  id: string;
  workflowId: string;
  /** Most agent turns one run may start */
  perRunBudget: number;
  perDayBudget: number;
  armedAt: number;
  status: GrantStatus;
  snoozeReason: SnoozeReason | null;
  /** Per-workflow quiet hours (null = none) */
  quiet: QuietHours | null;
  disarmedAt: number | null;
  // Why it was disarmed: an edit, a budget, stop-all, or the user switched it off.
  disarmReason: string | null;
}

export interface ArmRequest {
  workflowId: string;
  perRunBudget: number;
  perDayBudget: number;
  quiet: QuietHours | null;
}

export type ArmResult = { ok: true; grant: ArmGrant } | { ok: false; error: string };

export const defaultPerRunBudget = (worstCase: number): number =>
  Math.min(PER_RUN_BUDGET_CAP, Math.max(0, worstCase));

export const defaultPerDayBudget = (perRun: number): number =>
  Math.min(PER_DAY_BUDGET_CAP, perRun * 2);

export function budgetProblem(perRun: unknown, perDay: unknown, worstCase: number): string | null {
  if (typeof perRun !== 'number' || !Number.isInteger(perRun) || perRun < 0) {
    return 'The per-run budget must be a whole number of turns.';
  }
  if (typeof perDay !== 'number' || !Number.isInteger(perDay) || perDay < 0) {
    return 'The per-day budget must be a whole number of turns.';
  }
  if (perRun > PER_RUN_BUDGET_CAP)
    return `The per-run budget is at most ${PER_RUN_BUDGET_CAP} turns.`;
  if (perDay > PER_DAY_BUDGET_CAP)
    return `The per-day budget is at most ${PER_DAY_BUDGET_CAP} turns.`;
  if (perDay < perRun) return 'The per-day budget cannot be smaller than the per-run budget.';
  if (worstCase > 0 && perRun < 1)
    return 'This workflow starts agent turns: give it at least 1 turn per run.';
  return null;
}

export function quietHoursProblem(quiet: unknown): string | null {
  if (quiet === null) return null;
  if (typeof quiet !== 'object') return 'Quiet hours are not valid.';
  const q = quiet as Partial<QuietHours>;
  const hour = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 23;
  return hour(q.start) && hour(q.end) ? null : 'Quiet hours are whole hours from 0 to 23.';
}

export function inQuietHours(quiet: QuietHours | null | undefined, now: number): boolean {
  if (!quiet || quiet.start === quiet.end) return false;
  const hour = new Date(now).getHours();
  return quiet.start < quiet.end
    ? hour >= quiet.start && hour < quiet.end
    : hour >= quiet.start || hour < quiet.end;
}

/** The global quiet hours setting (workflows.quietHours) */
export interface GlobalQuietHours extends QuietHours {
  enabled: boolean;
}

export const DEFAULT_GLOBAL_QUIET: GlobalQuietHours = { enabled: false, start: 22, end: 7 };

// Local midnight at or before `now`.
export function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// what a local watcher reports ("tests went red", "a file changed"...). Not yet tied to a workflow.
export interface TriggerSignal {
  kind: TriggerKind;
  facts: TriggerFacts;
  workflowId?: string;
}

export type TriggerOutcome =
  | 'started'
  | 'dropped_busy'
  | 'dropped_quiet'
  | 'dropped_budget'
  | 'dropped_global_cap'
  | 'dropped_snoozed'
  | 'dropped_usage_limit'
  | 'dropped_cooldown'
  | 'dropped_invalid'
  | 'missed';

export const OUTCOME_TEXT: Record<TriggerOutcome, string> = {
  started: 'Started a run',
  dropped_busy: 'Dropped: the workflow was already running',
  dropped_quiet: 'Dropped: quiet hours',
  dropped_budget: 'Dropped: out of turn budget',
  dropped_global_cap: 'Dropped: the daily cap for all armed workflows was reached',
  dropped_snoozed: 'Dropped: armed workflows are snoozed',
  dropped_usage_limit: 'Dropped: usage limit reached',
  dropped_cooldown: 'Dropped: it ran a moment ago',
  dropped_invalid: 'Dropped: the workflow cannot run (needs fixing)',
  missed: 'Missed: the computer was off or asleep (never caught up)',
};

export interface TriggerEventRecord {
  id: string;
  ts: number;
  workflowId: string;
  kind: TriggerKind;
  summary: string;
  outcome: TriggerOutcome;
  runId: string | null;
}

export function triggerMatches(
  trigger: Trigger,
  signal: TriggerSignal,
  workflowId: string,
): boolean {
  if (trigger.kind !== signal.kind) return false;
  if (signal.workflowId !== undefined && signal.workflowId !== workflowId) return false;
  const facts = signal.facts;
  switch (trigger.kind) {
    case 'schedule':
      return signal.workflowId === workflowId;
    case 'tests':
      return facts.tests === trigger.on;
    case 'review':
      return facts.review === trigger.on;
    case 'terminal':
      return true;
    case 'task':
      if (trigger.requireNext && (facts.next_task ?? '') === '') return false;
      return trigger.lane === '' || facts.lane === trigger.lane;
    case 'folder': {
      // The watcher reports the folder it watched and the files (relative to it) that changed
      const strip = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
      if (strip(facts.root ?? '') !== strip(trigger.path)) return false;
      const files = (facts.files ?? '').split('\n').filter((f) => f !== '');
      if (files.length === 0) return false;
      return trigger.glob === '' || files.some((f) => matchesGlob(f, trigger.glob));
    }
    case 'branch': {
      const repo = (facts.repo ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
      const want = trigger.repo.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
      if (want !== '' && repo !== want) return false;
      return trigger.branch === '' || facts.branch === trigger.branch;
    }
    case 'github':
    case 'linear':
      return false; // needs integration: nothing can fire these yet
    default:
      return false;
  }
}

/** The text `{input}` gets for an armed run: what fired it, in one line */
export function triggerInputText(signal: TriggerSignal): string {
  return signal.facts.summary ?? signal.kind;
}

export interface ArmSheet {
  workflowId: string;
  workflowName: string;
  triggerText: string;
  worstCaseTurns: number;
  perRunDefault: number;
  perDayDefault: number;
  perRunCap: number;
  perDayCap: number;
  globalDailyCap: number;
  globalUsedToday: number;
  /** this workflow's current grant, if any */
  grant: ArmGrant | null;
  quietDefault: QuietHours | null;
  // "This can start up to X turns a day without asking you" for the defaults.
  maxPerDayText: string;
  blocker: string | null;
}

export const maxPerDayText = (turnsPerDay: number): string =>
  turnsPerDay === 0
    ? 'This starts no agent turns. It can only run checks, waits and notifications.'
    : `This can start up to ${turnsPerDay} ${turnsPerDay === 1 ? 'turn' : 'turns'} a day without asking you.`;

export interface GrantView {
  grant: ArmGrant;
  workflowName: string;
  turnsToday: number;
  quietNow: boolean;
  running: boolean;
}

/** The always-visible counter and the arming overview. `appInitiatedCalls` stays 0 (UsageMeter). */
export interface AutomationStatus {
  /** "Automated turns (armed workflows)": today's count and the global budget */
  turnsToday: number;
  dailyCap: number;
  rearmPending: number;
  rearmReason: SnoozeReason | null;
  armedCount: number;
  snoozedCount: number;
  paused: boolean;
  quietNow: boolean;
  usageLimited: boolean;
  grants: GrantView[];
  recentDrops: TriggerEventRecord[];
}

export const RE_ARM_TEXT = (n: number): string =>
  `Re-arm ${n} ${n === 1 ? 'workflow' : 'workflows'}?`;

export const EMPTY_AUTOMATION_STATUS: AutomationStatus = {
  turnsToday: 0,
  dailyCap: DEFAULT_GLOBAL_DAILY_CAP,
  rearmPending: 0,
  rearmReason: null,
  armedCount: 0,
  snoozedCount: 0,
  paused: false,
  quietNow: false,
  usageLimited: false,
  grants: [],
  recentDrops: [],
};
