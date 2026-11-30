import type { WorkflowRunView } from './workflow';
import type { AutomationStatus, GrantView } from './workflowArming';

export type AlarmState = 'none' | 'ticking' | 'zzz';

export interface AlarmView {
  state: AlarmState;
  // Why it sleeps ('snoozed' | 'quiet' | 'paused'), or null.
  cover: 'snoozed' | 'quiet' | 'paused' | null;
  budgetLeft: number;
  turnsLeftToday: number;
  perDayBudget: number;
  /** One sentence for the tooltip */
  text: string;
}

export const NO_ALARM: AlarmView = {
  state: 'none',
  cover: null,
  budgetLeft: 1,
  turnsLeftToday: 0,
  perDayBudget: 0,
  text: 'Not armed',
};

export function alarmOfGrant(view: GrantView | undefined, paused = false): AlarmView {
  if (!view || view.grant.status === 'disarmed') return NO_ALARM;
  const perDay = view.grant.perDayBudget;
  const left = Math.max(0, perDay - view.turnsToday);
  const budgetLeft = perDay <= 0 ? 1 : Math.min(1, left / perDay);
  const budgetText =
    perDay <= 0 ? 'no turn budget needed' : `${left} of ${perDay} turns left today`;
  if (view.grant.status === 'snoozed' || paused) {
    const cover = paused && view.grant.status !== 'snoozed' ? 'paused' : 'snoozed';
    return {
      state: 'zzz',
      cover,
      budgetLeft,
      turnsLeftToday: left,
      perDayBudget: perDay,
      text:
        view.grant.snoozeReason === 'restart'
          ? 'Snoozed since Crew started. Re-arm it to wake it.'
          : 'Snoozed. Resume to wake it.',
    };
  }
  if (view.quietNow) {
    return {
      state: 'zzz',
      cover: 'quiet',
      budgetLeft,
      turnsLeftToday: left,
      perDayBudget: perDay,
      text: 'Quiet hours: it will not start until they end.',
    };
  }
  return {
    state: 'ticking',
    cover: null,
    budgetLeft,
    turnsLeftToday: left,
    perDayBudget: perDay,
    text: `Armed: ${budgetText}`,
  };
}

export function alarmFor(workflowId: string, status: AutomationStatus): AlarmView {
  return alarmOfGrant(
    status.grants.find((g) => g.grant.workflowId === workflowId),
    status.paused,
  );
}

export interface WorkflowAlarm {
  workflowId: string;
  workflowName: string;
  alarm: AlarmView;
}

/** Every workflow that has a clock, armed ones first (what the office whiteboard shows) */
export function activeAlarms(status: AutomationStatus): WorkflowAlarm[] {
  return status.grants
    .map((g) => ({
      workflowId: g.grant.workflowId,
      workflowName: g.workflowName,
      alarm: alarmOfGrant(g, status.paused),
    }))
    .filter((a) => a.alarm.state !== 'none')
    .sort(
      (a, b) =>
        Number(b.alarm.state === 'ticking') - Number(a.alarm.state === 'ticking') ||
        a.workflowName.localeCompare(b.workflowName),
    );
}

// Armed runs that are new since the last look: each one rings the clock and sends the first agent
// to the board
export function newArmedRuns(
  seen: ReadonlySet<string>,
  runs: readonly WorkflowRunView[],
): WorkflowRunView[] {
  return runs.filter((r) => r.kind === 'armed' && r.status === 'running' && !seen.has(r.id));
}

export function firstAgentOf(run: Pick<WorkflowRunView, 'steps'>): string | null {
  for (const step of run.steps) if (step.agentId !== '') return step.agentId;
  return null;
}

export type RunEnding = 'done' | 'failed';

export function endingOf(
  run: Pick<WorkflowRunView, 'status' | 'steps' | 'error'>,
): RunEnding | null {
  if (run.status === 'running' || run.status === 'paused') return null;
  if (run.status === 'done' && !run.steps.some((s) => s.status === 'failed')) return 'done';
  return 'failed';
}
