import { describe, expect, it } from 'vitest';
import {
  NO_ALARM,
  activeAlarms,
  alarmFor,
  alarmOfGrant,
  endingOf,
  firstAgentOf,
  newArmedRuns,
} from './workflowAlarm';
import {
  EMPTY_AUTOMATION_STATUS,
  type ArmGrant,
  type AutomationStatus,
  type GrantView,
} from './workflowArming';
import type { WorkflowRunView } from './workflow';

const grant = (patch: Partial<ArmGrant> = {}): ArmGrant => ({
  id: 'g1',
  workflowId: 'w1',
  perRunBudget: 3,
  perDayBudget: 6,
  armedAt: 0,
  status: 'armed',
  snoozeReason: null,
  quiet: null,
  disarmedAt: null,
  disarmReason: null,
  ...patch,
});
const view = (patch: Partial<GrantView> = {}, g: Partial<ArmGrant> = {}): GrantView => ({
  grant: grant(g),
  workflowName: 'Fix CI',
  turnsToday: 0,
  quietNow: false,
  running: false,
  ...patch,
});
const status = (grants: GrantView[], patch: Partial<AutomationStatus> = {}): AutomationStatus => ({
  ...EMPTY_AUTOMATION_STATUS,
  grants,
  ...patch,
});

describe('the armed alarm clock', () => {
  it('ticks when armed, shows the budget left today as a pie, and has no clock when disarmed', () => {
    const half = alarmOfGrant(view({ turnsToday: 3 }));
    expect(half).toMatchObject({
      state: 'ticking',
      cover: null,
      budgetLeft: 0.5,
      turnsLeftToday: 3,
      perDayBudget: 6,
    });
    expect(half.text).toBe('Armed: 3 of 6 turns left today');
    expect(alarmOfGrant(view({ turnsToday: 6 })).budgetLeft).toBe(0);
    expect(alarmOfGrant(view({ turnsToday: 99 })).budgetLeft).toBe(0);
    expect(alarmOfGrant(view({}, { status: 'disarmed' }))).toEqual(NO_ALARM);
    expect(alarmOfGrant(undefined)).toEqual(NO_ALARM);
  });

  it('a zero-turn workflow keeps a full pie (it has no budget to spend)', () => {
    const watch = alarmOfGrant(view({}, { perDayBudget: 0, perRunBudget: 0 }));
    expect(watch.budgetLeft).toBe(1);
    expect(watch.text).toContain('no turn budget');
  });

  it('a snoozed grant or quiet hours cover the clock with zzz', () => {
    const restart = alarmOfGrant(view({}, { status: 'snoozed', snoozeReason: 'restart' }));
    expect(restart).toMatchObject({ state: 'zzz', cover: 'snoozed' });
    expect(restart.text).toMatch(/Re-arm/);
    const quiet = alarmOfGrant(view({ quietNow: true }));
    expect(quiet).toMatchObject({ state: 'zzz', cover: 'quiet' });
    const paused = alarmOfGrant(view(), true);
    expect(paused).toMatchObject({ state: 'zzz', cover: 'paused' });
  });

  it('reads a workflow clock from the broadcast status, and pause-all puts every clock to sleep', () => {
    const s = status([view({ turnsToday: 1 })]);
    expect(alarmFor('w1', s).state).toBe('ticking');
    expect(alarmFor('other', s)).toEqual(NO_ALARM);
    expect(alarmFor('w1', { ...s, paused: true }).state).toBe('zzz');
  });

  it('lists the clocks for the office whiteboard, ticking ones first and disarmed ones left out', () => {
    const s = status([
      {
        ...view(
          { workflowName: 'Zeta' },
          { id: 'g2', workflowId: 'w2', status: 'snoozed', snoozeReason: 'paused' },
        ),
      },
      view({ workflowName: 'Beta' }, { id: 'g3', workflowId: 'w3' }),
      view({ workflowName: 'Alpha' }, { id: 'g4', workflowId: 'w4', status: 'disarmed' }),
      view({ workflowName: 'Alpha' }, { id: 'g5', workflowId: 'w5' }),
    ]);
    expect(activeAlarms(s).map((a) => `${a.workflowName}:${a.alarm.state}`)).toEqual([
      'Alpha:ticking',
      'Beta:ticking',
      'Zeta:zzz',
    ]);
  });
});

const run = (patch: Partial<WorkflowRunView>): WorkflowRunView =>
  ({
    id: 'r1',
    workflowId: 'w1',
    workflowName: 'Fix CI',
    status: 'running',
    kind: 'armed',
    steps: [],
    error: undefined,
    ...patch,
  }) as WorkflowRunView;

describe('when a trigger fires', () => {
  it('rings once per new armed run, never for a manual run or one already seen', () => {
    const runs = [
      run({ id: 'a' }),
      run({ id: 'b', kind: 'manual' }),
      run({ id: 'c', status: 'done' }),
      run({ id: 'd' }),
    ];
    expect(newArmedRuns(new Set(['d']), runs).map((r) => r.id)).toEqual(['a']);
    expect(newArmedRuns(new Set(), []).length).toBe(0);
  });

  it('the first agent of the run unpins the card', () => {
    const steps = [
      { agentId: '' },
      { agentId: 'maya' },
      { agentId: 'theo' },
    ] as WorkflowRunView['steps'];
    expect(firstAgentOf({ steps })).toBe('maya');
    expect(firstAgentOf({ steps: [{ agentId: '' }] as WorkflowRunView['steps'] })).toBeNull();
  });

  it('a finished run gets the gold stamp, a stopped one the rain cloud, a running one nothing', () => {
    expect(endingOf(run({ status: 'done' }))).toBe('done');
    expect(endingOf(run({ status: 'stopped' }))).toBe('failed');
    expect(endingOf(run({ status: 'running' }))).toBeNull();
    expect(endingOf(run({ status: 'paused' }))).toBeNull();
  });
});
