import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  newStep,
  normalizeSteps,
  type AgentStep,
  type CheckStep,
  type GateStep,
  type LoopStep,
  type Step,
} from '@shared/workflow';
import { MIN_ARMED_RUN_GAP_MS, type ArmGrant, type TriggerSignal } from '@shared/workflowArming';
import type { Trigger } from '@shared/workflowTriggers';
import { ManualScheduler } from '../agents/Scheduler';
import { mintTicket } from '../agents/tickets';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { countAutomatedTurns, getGrant, listGrants, listTriggerEvents } from '../storage/arming';
import type { Db } from '../storage';
import { saveWorkflow } from '../storage/workflows';
import type { CheckRunResult } from './checkRunner';
import { TriggerDispatcher } from './TriggerDispatcher';
import { WorkflowRunner } from './WorkflowRunner';
import { FakeAgents, FakeHandoffs, config } from './workflowTestKit';

const A = 'planner';
const B = 'builder';

const agent = (name: string, id: string, instruction = ''): AgentStep => ({
  ...(newStep('agent', id) as AgentStep),
  name,
  instruction,
});
const check = (name: string): CheckStep => ({ ...(newStep('check') as CheckStep), name });
const gate = (name: string): GateStep => ({
  ...(newStep('gate') as GateStep),
  name,
  mode: 'approve',
});
const loop = (name: string, body: Step[], max: number): LoopStep => ({
  ...(newStep('loop') as LoopStep),
  name,
  max,
  body,
});

const DAY = 24 * 3600 * 1000;
const NOON = new Date(2026, 10, 18, 12, 0).getTime();

let db: Db;
let agents: FakeAgents;
let handoffs: FakeHandoffs;
let clock: ManualScheduler;
let now: number;
let runner: WorkflowRunner;
let dispatcher: TriggerDispatcher;
let ids = 0;
let usageLimited: boolean;
let globalCap: number;
let globalQuiet: { enabled: boolean; start: number; end: number };
let statuses: number;
let nextChecks: CheckRunResult[];

const red = (): TriggerSignal => ({
  kind: 'tests',
  facts: { tests: 'red', summary: 'The tests went red' },
});
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function makeRunner(): WorkflowRunner {
  const r = new WorkflowRunner({
    db,
    agents,
    handoffs,
    scheduler: clock,
    onChanged: () => {},
    now: () => now,
    newId: () => `run-${++ids}`,
    room: () => ({ allowed: [], testCommand: 'npm test' }),
    runCheck: () =>
      Promise.resolve(
        nextChecks.shift() ?? {
          ok: true,
          exitCode: 1,
          passed: false,
          tail: 'FAIL',
          timedOut: false,
        },
      ),
    usageLimited: () => usageLimited,
    onBudgetReached: (id, reason) => dispatcher.budgetReached(id, reason),
  });
  agents.runner = r;
  return r;
}

function makeDispatcher(over: { runner?: WorkflowRunner } = {}): TriggerDispatcher {
  return new TriggerDispatcher({
    db,
    runner: over.runner ?? runner,
    now: () => now,
    newId: () => `id-${++ids}`,
    globalDailyCap: () => globalCap,
    globalQuiet: () => globalQuiet,
    usageLimited: () => usageLimited,
    templateBudget: (id) => (id === 'tmpl' ? { perRun: 3, perDay: 6 } : undefined),
    onChanged: () => {
      statuses++;
    },
  });
}

const wf = (
  steps: Step[],
  trigger: Trigger = { kind: 'tests', on: 'red' },
  templateId: string | null = null,
) =>
  saveWorkflow(db, {
    name: 'W',
    steps: normalizeSteps(steps),
    trigger,
    workspacePath: '/ws/planner',
    templateId,
  })!;

const armIt = (
  workflowId: string,
  perRunBudget = 2,
  perDayBudget = 4,
  quiet: { start: number; end: number } | null = null,
) => dispatcher.arm({ workflowId, perRunBudget, perDayBudget, quiet });

const finish = (agentId: string) => agents.end(agentId, 'done', 'ok');
const run = () => runner.list().at(-1)!;

beforeEach(() => {
  ids = 0;
  now = NOON;
  clock = new ManualScheduler();
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  agents = new FakeAgents();
  agents.add(config(A, 'Planner', '#4f8cff'));
  agents.add(config(B, 'Builder', '#ef5350'));
  handoffs = new FakeHandoffs();
  usageLimited = false;
  globalCap = 40;
  globalQuiet = { enabled: false, start: 22, end: 7 };
  statuses = 0;
  nextChecks = [];
  runner = makeRunner();
  dispatcher = makeDispatcher();
});
afterEach(() => {
  dispatcher.dispose();
  runner.dispose();
  db.close();
});

describe('arming is a permission, not a ticket', () => {
  it('arming creates a persisted ArmGrant and mints and starts nothing', () => {
    const w = wf([agent('a', A, 'x')]);
    const result = armIt(w.id, 2, 4, { start: 22, end: 7 });
    expect(result).toMatchObject({
      ok: true,
      grant: {
        workflowId: w.id,
        perRunBudget: 2,
        perDayBudget: 4,
        status: 'armed',
        quiet: { start: 22, end: 7 },
      },
    });
    expect(getGrant(db, w.id)).toMatchObject({ status: 'armed', armedAt: NOON });
    expect(agents.sends).toHaveLength(0);
    expect(agents.ticketLog).toHaveLength(0);
    expect(countAutomatedTurns(db, 0)).toBe(0);
    expect(runner.list()).toHaveLength(0);
  });

  it('refuses a manual workflow, a trigger that needs an integration, bad budgets and a workflow that cannot run', () => {
    expect(armIt(wf([agent('a', A)], { kind: 'manual' }).id)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Pick a trigger/),
    });
    expect(
      armIt(wf([agent('a', A)], { kind: 'github', event: 'pr_opened', label: '' }).id),
    ).toMatchObject({ ok: false, error: expect.stringMatching(/integration/) });
    const w = wf([agent('a', A)]);
    expect(armIt(w.id, 21, 40)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/at most 20/),
    });
    expect(armIt(w.id, 2, 101)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/at most 100/),
    });
    expect(armIt(w.id, 5, 2)).toMatchObject({ ok: false });
    expect(armIt(w.id, 0, 0)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/at least 1/),
    });
    expect(
      dispatcher.arm({
        workflowId: w.id,
        perRunBudget: 1,
        perDayBudget: 2,
        quiet: { start: 25, end: 1 },
      }),
    ).toMatchObject({ ok: false });
    expect(armIt('missing')).toMatchObject({ ok: false, error: 'That workflow is gone.' });
    const broken = wf([agent('a', 'gone-agent')]);
    expect(armIt(broken.id)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/agent was removed/),
    });
    expect(listGrants(db)).toEqual([]);
  });

  it("the arming sheet shows the defaults (worst case capped at 20, 2x per day, the template's budget) and what a day can cost", () => {
    const body: Step[] = [loop('l', [agent('f', A), check('c')], 5), agent('b', A), agent('c', A)];
    const sheet = dispatcher.armingSheet(wf(body).id)!;
    expect(sheet).toMatchObject({
      worstCaseTurns: 7,
      perRunDefault: 7,
      perDayDefault: 14,
      perRunCap: 20,
      perDayCap: 100,
      globalDailyCap: 40,
      globalUsedToday: 0,
      blocker: null,
      grant: null,
    });
    expect(sheet.triggerText).toBe('When the tests go red');
    expect(sheet.maxPerDayText).toBe('This can start up to 14 turns a day without asking you.');
    const big = Array.from({ length: 12 }, (_, i) => agent(`s${i}`, A));
    expect(dispatcher.armingSheet(wf([loop('l', [...big, check('c')], 5)]).id)).toMatchObject({
      worstCaseTurns: 60,
      perRunDefault: 20,
      perDayDefault: 40,
    });
    const fromTemplate = dispatcher.armingSheet(
      wf([agent('a', A)], { kind: 'tests', on: 'red' }, 'tmpl').id,
    )!;
    expect(fromTemplate).toMatchObject({ perRunDefault: 3, perDayDefault: 6 }); // the template's own suggested budget
    expect(dispatcher.armingSheet(wf([agent('a', A)], { kind: 'manual' }).id)?.blocker).toMatch(
      /Pick a trigger/,
    );
    expect(dispatcher.armingSheet('missing')).toBeNull();
    const zero = dispatcher.armingSheet(wf([check('c')]).id)!;
    expect(zero).toMatchObject({ worstCaseTurns: 0, perRunDefault: 0, perDayDefault: 0 });
    expect(zero.maxPerDayText).toMatch(/no agent turns/);
  });

  it('disarm is the owner switching it off; the grant stays on record as disarmed', () => {
    const w = wf([agent('a', A)]);
    armIt(w.id);
    expect(dispatcher.disarm(w.id)).toBe(true);
    expect(dispatcher.disarm(w.id)).toBe(false);
    expect(getGrant(db, w.id)).toMatchObject({
      status: 'disarmed',
      disarmReason: 'You switched it off.',
    });
    expect(dispatcher.fire(red())).toEqual([]);
    expect(agents.sends).toHaveLength(0);
  });

  it('any edit to the workflow disarms it, so a trigger starts nothing until it is armed again', () => {
    const w = wf([agent('a', A, 'v1')]);
    armIt(w.id);
    saveWorkflow(db, {
      id: w.id,
      name: w.name,
      steps: normalizeSteps([agent('a', A, 'v2')]),
      trigger: w.trigger,
    });
    expect(getGrant(db, w.id)?.status).toBe('disarmed');
    expect(dispatcher.fire(red())).toEqual([]);
    expect(agents.ticketLog).toHaveLength(0);
    expect(armIt(w.id)).toMatchObject({ ok: true });
    expect(dispatcher.fire(red())).toHaveLength(1);
    expect(agents.ticketLog).toHaveLength(1);
  });
});

describe('a trigger starts a run, and every turn is paid with a ticket drawn from the live grant', () => {
  it('draws a kind "armed-run" ticket carrying the grant id, trigger event id and workflow id', () => {
    const w = wf([agent('a', A, 'Fix it: {trigger.summary}')]);
    const grant = (armIt(w.id) as { grant: ArmGrant }).grant;
    const [event] = dispatcher.fire(red());
    expect(event).toMatchObject({
      workflowId: w.id,
      kind: 'tests',
      outcome: 'started',
      runId: run().id,
    });
    expect(agents.sends[0]?.text).toBe('Fix it: The tests went red');
    expect(agents.ticketLog).toEqual([
      {
        kind: 'armed-run',
        armed: { grantId: grant.id, triggerEventId: event!.id, workflowId: w.id },
      },
    ]);
    expect(run()).toMatchObject({
      kind: 'armed',
      grantId: grant.id,
      triggerEventId: event!.id,
      input: 'The tests went red',
    });
    expect(countAutomatedTurns(db, 0)).toBe(1);
    expect(agents.refused).toBe(0);
  });

  it('draws ONE ticket per turn, at the moment the turn begins (never the whole worst case up front)', () => {
    const w = wf([agent('a', A, 'x'), agent('b', B, 'y'), agent('c', A, 'z')]);
    armIt(w.id, 3, 6);
    dispatcher.fire(red());
    expect(countAutomatedTurns(db, 0)).toBe(1);
    finish(A);
    handoffs.arrive();
    expect(countAutomatedTurns(db, 0)).toBe(2);
  });

  it('the budget a running run shows is what was armed, however many turns it has used', () => {
    const w = wf([agent('a', A, 'x'), agent('b', B, 'y'), agent('c', A, 'z')]);
    armIt(w.id, 3, 9);
    dispatcher.fire(red());
    expect(run()).toMatchObject({ turnsUsed: 1, turnBudget: 3 });
    finish(A);
    handoffs.arrive();
    expect(run()).toMatchObject({ turnsUsed: 2, turnBudget: 3 });
  });

  it('no armed ticket without a live grant: nothing is minted for a workflow that was never armed', () => {
    wf([agent('a', A)]);
    expect(dispatcher.fire(red())).toEqual([]);
    expect(agents.sends).toHaveLength(0);
    expect(countAutomatedTurns(db, 0)).toBe(0);
  });

  it('a trigger of another kind or another room starts nothing', () => {
    const w = wf([agent('a', A)]);
    armIt(w.id);
    expect(dispatcher.fire({ kind: 'terminal', facts: {} })).toEqual([]);
    expect(dispatcher.fire({ kind: 'tests', facts: { tests: 'green' } })).toEqual([]);
    expect(
      dispatcher.fire({ kind: 'tests', facts: { tests: 'red', workspace: '/some/other/room' } }),
    ).toEqual([]);
    expect(agents.sends).toHaveLength(0);
    expect(
      dispatcher.fire({ kind: 'tests', facts: { tests: 'red', workspace: '/ws/planner/' } }),
    ).toHaveLength(1);
  });

  it('disarming in the MIDDLE of a run stops further tickets: the next turn mints nothing and the run parks', () => {
    const w = wf([agent('a', A, 'x'), agent('b', B, 'y')]);
    armIt(w.id, 2, 4);
    dispatcher.fire(red());
    expect(agents.sends).toHaveLength(1);
    dispatcher.disarm(w.id, 'owner');
    finish(A);
    handoffs.arrive();
    expect(agents.sends).toHaveLength(1);
    expect(countAutomatedTurns(db, 0)).toBe(1);
    expect(run().status).toBe('paused');
    expect(run().pause?.message).toMatch(/no longer armed/);
  });

  it('editing a workflow in the middle of a run disarms it and stops further tickets too', () => {
    const w = wf([agent('a', A, 'x'), agent('b', B, 'y')]);
    armIt(w.id, 2, 4);
    dispatcher.fire(red());
    saveWorkflow(db, {
      id: w.id,
      name: 'W',
      steps: normalizeSteps([agent('a', A, 'changed')]),
      trigger: w.trigger,
    });
    finish(A);
    handoffs.arrive();
    expect(agents.sends).toHaveLength(1);
    expect(countAutomatedTurns(db, 0)).toBe(1);
  });

  it('a grant that was replaced by a newer arming cannot be used by an old run', () => {
    const w = wf([agent('a', A, 'x'), agent('b', B, 'y')]);
    armIt(w.id, 2, 4);
    dispatcher.fire(red());
    armIt(w.id, 2, 4); // a new grant id
    finish(A);
    handoffs.arrive();
    expect(agents.sends).toHaveLength(1);
  });
});

describe('budgets are hard', () => {
  it('per run: a run can never draw more than its per-run budget; at the end the run parks and the workflow disarms', () => {
    const w = wf([agent('a', A, 'x'), agent('b', B, 'y'), agent('c', A, 'z')]);
    armIt(w.id, 2, 10);
    dispatcher.fire(red());
    finish(A);
    handoffs.arrive();
    finish(B);
    handoffs.arrive();
    expect(agents.sends).toHaveLength(2);
    expect(countAutomatedTurns(db, 0)).toBe(2);
    expect(run().status).toBe('paused');
    expect(run().pause).toMatchObject({ reason: 'budget' });
    expect(run().gate).toMatchObject({ kind: 'budget' });
    expect(getGrant(db, w.id)).toMatchObject({
      status: 'disarmed',
      disarmReason: expect.stringMatching(/turn budget/),
    });
    clock.advance(7 * DAY);
    expect(agents.sends).toHaveLength(2);
  });

  it("per run: the run is never confirmed for more than a loop's budget either", async () => {
    const w = wf([check('first'), loop('l', [agent('f', A, 'fix'), check('c')], 5)]);
    armIt(w.id, 2, 10);
    dispatcher.fire(red());
    await settle();
    for (let i = 0; i < 4; i++) {
      if (agents.get(A)!.busy) finish(A);
      await settle();
      now += 500;
      clock.advance(500);
      await settle();
    }
    expect(agents.sends).toHaveLength(2);
    expect(countAutomatedTurns(db, 0)).toBe(2);
  });

  it('per day: a workflow cannot draw more than its per-day budget across runs; the trigger is dropped and logged', () => {
    const w = wf([agent('a', A, 'x')]);
    armIt(w.id, 1, 2);
    for (let i = 0; i < 2; i++) {
      expect(dispatcher.fire(red())[0]?.outcome).toBe('started');
      finish(A);
      now += MIN_ARMED_RUN_GAP_MS + 1;
    }
    const third = dispatcher.fire(red())[0];
    expect(third?.outcome).toBe('dropped_budget');
    expect(agents.sends).toHaveLength(2);
    expect(countAutomatedTurns(db, 0, w.id)).toBe(2);
    // the next local day the budget is fresh
    now = NOON + DAY;
    expect(dispatcher.fire(red())[0]?.outcome).toBe('started');
    expect(agents.sends).toHaveLength(3);
  });

  it('globally: all armed workflows together never exceed the daily cap', () => {
    globalCap = 3;
    const w1 = wf([agent('a', A, 'x')], { kind: 'tests', on: 'red' });
    const w2 = wf([agent('a', B, 'y')], { kind: 'terminal' });
    armIt(w1.id, 2, 10);
    armIt(w2.id, 2, 10);
    dispatcher.fire(red());
    finish(A);
    now += MIN_ARMED_RUN_GAP_MS + 1;
    dispatcher.fire(red());
    finish(A);
    now += MIN_ARMED_RUN_GAP_MS + 1;
    dispatcher.fire({ kind: 'terminal', facts: {} });
    finish(B);
    expect(countAutomatedTurns(db, 0)).toBe(3);
    now += MIN_ARMED_RUN_GAP_MS + 1;
    expect(dispatcher.fire(red())[0]?.outcome).toBe('dropped_global_cap');
    expect(dispatcher.fire({ kind: 'terminal', facts: {} })[0]?.outcome).toBe('dropped_global_cap');
    expect(agents.sends).toHaveLength(3);
    expect(countAutomatedTurns(db, 0)).toBe(3);
  });

  it('the global cap also stops a run that is already going, and disarms its workflow', () => {
    globalCap = 1;
    const w = wf([agent('a', A, 'x'), agent('b', B, 'y')]);
    armIt(w.id, 2, 10);
    dispatcher.fire(red());
    finish(A);
    handoffs.arrive();
    expect(agents.sends).toHaveLength(1);
    expect(run().pause).toMatchObject({ reason: 'budget' });
    expect(getGrant(db, w.id)?.disarmReason).toMatch(/daily cap/);
  });

  it('a workflow that uses no turns can run without a budget but never draws a ticket', () => {
    const w = wf([check('c')]);
    nextChecks = [{ ok: true, exitCode: 0, passed: true, tail: '', timedOut: false }];
    armIt(w.id, 0, 0);
    expect(dispatcher.fire(red())[0]?.outcome).toBe('started');
    expect(countAutomatedTurns(db, 0)).toBe(0);
  });

  it('the turn counter is per local day and survives a restart (it is in the database)', () => {
    const w = wf([agent('a', A, 'x')]);
    armIt(w.id, 1, 5);
    dispatcher.fire(red());
    expect(dispatcher.status().turnsToday).toBe(1);
    const again = makeDispatcher();
    expect(again.status().turnsToday).toBe(1);
    now = NOON + DAY;
    expect(again.status().turnsToday).toBe(0);
    again.dispose();
  });
});

describe('snoozed grants and restarts mint nothing', () => {
  it('a snoozed grant mints nothing and its triggers are dropped and logged', () => {
    const w = wf([agent('a', A, 'x')]);
    armIt(w.id);
    dispatcher.pauseAll();
    const [event] = dispatcher.fire(red());
    expect(event?.outcome).toBe('dropped_snoozed');
    expect(agents.sends).toHaveLength(0);
    expect(agents.ticketLog).toHaveLength(0);
    expect(countAutomatedTurns(db, 0)).toBe(0);
    expect(listTriggerEvents(db, 10, true).map((e) => e.outcome)).toEqual(['dropped_snoozed']);
  });

  it('a RESTART mints nothing: every armed grant comes back snoozed behind one "Re-arm N workflows?" state', () => {
    const w1 = wf([agent('a', A, 'x')]);
    const w2 = wf([agent('a', B, 'y')], { kind: 'terminal' });
    armIt(w1.id);
    armIt(w2.id);
    dispatcher.dispose();
    runner.dispose();

    // "restart": a fresh runner and dispatcher over the same database
    runner = makeRunner();
    dispatcher = makeDispatcher();
    expect(listGrants(db).map((g) => [g.status, g.snoozeReason])).toEqual([
      ['snoozed', 'restart'],
      ['snoozed', 'restart'],
    ]);
    const status = dispatcher.status();
    expect(status).toMatchObject({
      rearmPending: 2,
      rearmReason: 'restart',
      armedCount: 0,
      snoozedCount: 2,
    });
    expect(dispatcher.fire(red())[0]?.outcome).toBe('dropped_snoozed');
    expect(agents.ticketLog).toHaveLength(0);
    clock.advance(7 * DAY);
    expect(agents.sends).toHaveLength(0);
    expect(countAutomatedTurns(db, 0)).toBe(0);

    // one click re-arms them; only then can a trigger start a run
    expect(dispatcher.rearmAll()).toMatchObject({ grants: 2 });
    expect(dispatcher.status()).toMatchObject({ rearmPending: 0, armedCount: 2 });
    expect(dispatcher.fire(red())[0]?.outcome).toBe('started');
  });

  it('a run in progress at restart is marked stopped, and nothing continues it', () => {
    const w = wf([agent('a', A, 'x'), agent('b', B, 'y')]);
    armIt(w.id, 2, 4);
    dispatcher.fire(red());
    runner.dispose();
    runner = makeRunner();
    dispatcher = makeDispatcher();
    expect(runner.list()).toEqual([]);
    const rows = db.all<{ status: string }>('SELECT status FROM workflow_runs');
    expect(rows).toEqual([{ status: 'stopped' }]);
    expect(agents.sends).toHaveLength(1);
  });

  it('disarmed grants are not brought back by a restart or a re-arm', () => {
    const w = wf([agent('a', A, 'x')]);
    armIt(w.id);
    dispatcher.disarm(w.id);
    dispatcher.dispose();
    dispatcher = makeDispatcher();
    expect(dispatcher.rearmAll().grants).toBe(0);
    expect(getGrant(db, w.id)?.status).toBe('disarmed');
  });
});

describe('pause all and stop all', () => {
  it('Pause all snoozes every grant and pauses every run after its current step; resuming re-arms them', () => {
    const w = wf([agent('a', A, 'x'), agent('b', B, 'y')]);
    armIt(w.id, 2, 4);
    dispatcher.fire(red());
    expect(dispatcher.pauseAll()).toEqual({ grants: 1, runs: 1 });
    expect(getGrant(db, w.id)).toMatchObject({ status: 'snoozed', snoozeReason: 'paused' });
    expect(dispatcher.status()).toMatchObject({
      paused: true,
      rearmPending: 1,
      rearmReason: 'paused',
    });
    finish(A);
    expect(handoffs.list).toHaveLength(0);
    expect(agents.sends).toHaveLength(1); // the next step did not start
    expect(run().status).toBe('paused');
    // arming while paused does not sneak past the pause
    const other = wf([agent('a', A, 'z')], { kind: 'terminal' });
    expect((armIt(other.id) as { grant: ArmGrant }).grant.status).toBe('snoozed');

    expect(dispatcher.rearmAll()).toMatchObject({ grants: 2, runs: 1 });
    expect(dispatcher.status().paused).toBe(false);
    expect(run().status).toBe('running');
    handoffs.arrive();
    expect(agents.sends).toHaveLength(2);
  });

  it('Stop all stops current turns, discards tickets and disarms everything', () => {
    const w1 = wf([agent('a', A, 'x'), agent('b', B, 'y')]);
    const w2 = wf([agent('a', B, 'y')], { kind: 'terminal' });
    armIt(w1.id, 2, 4);
    armIt(w2.id, 1, 2);
    dispatcher.fire(red());
    expect(dispatcher.stopAll()).toEqual({ grants: 2, runs: 1 });
    expect(listGrants(db).map((g) => g.status)).toEqual(['disarmed', 'disarmed']);
    expect(run().status).toBe('stopped');
    expect(agents.stops).toEqual([A]);
    agents.end(A, 'stopped', '');
    clock.advance(7 * DAY);
    expect(agents.sends).toHaveLength(1);
    expect(dispatcher.fire(red())).toEqual([]);
    expect(dispatcher.fire({ kind: 'terminal', facts: {} })).toEqual([]);
    expect(agents.sends).toHaveLength(1);
  });
});

describe('when a trigger may start a run', () => {
  it('one run per workflow at a time: a trigger during a run is dropped and logged', () => {
    const w = wf([agent('a', A, 'x')]);
    armIt(w.id, 1, 5);
    expect(dispatcher.fire(red())[0]?.outcome).toBe('started');
    expect(dispatcher.fire(red())[0]?.outcome).toBe('dropped_busy');
    expect(agents.sends).toHaveLength(1);
    expect(listTriggerEvents(db, 10, true)[0]).toMatchObject({
      outcome: 'dropped_busy',
      workflowId: w.id,
    });
    finish(A);
    now += MIN_ARMED_RUN_GAP_MS + 1;
    expect(dispatcher.fire(red())[0]?.outcome).toBe('started');
  });

  it('a run parked at a gate still counts as running (it does not pile up)', () => {
    const w = wf([agent('a', A, 'x'), gate('g')]);
    armIt(w.id, 1, 5);
    dispatcher.fire(red());
    finish(A);
    expect(run().gate).not.toBeNull();
    now += DAY;
    expect(dispatcher.fire(red())[0]?.outcome).toBe('dropped_busy');
  });

  it('a flapping trigger is held back by the cooldown between runs', async () => {
    const w = wf([check('c')]);
    nextChecks = [{ ok: true, exitCode: 0, passed: true, tail: '', timedOut: false }];
    armIt(w.id, 0, 0);
    expect(dispatcher.fire(red())[0]?.outcome).toBe('started');
    await settle();
    expect(dispatcher.fire(red())[0]?.outcome).toBe('dropped_cooldown');
    now += MIN_ARMED_RUN_GAP_MS + 1;
    expect(dispatcher.fire(red())[0]?.outcome).toBe('started');
  });

  it('quiet hours, per workflow and global: dropped triggers are logged for the return recap', () => {
    const w = wf([agent('a', A, 'x')]);
    armIt(w.id, 1, 5, { start: 11, end: 13 }); // it is 12:00
    expect(dispatcher.fire(red())[0]?.outcome).toBe('dropped_quiet');
    expect(dispatcher.status().grants[0]?.quietNow).toBe(true);
    armIt(w.id, 1, 5, null);
    globalQuiet = { enabled: true, start: 9, end: 17 };
    expect(dispatcher.fire(red())[0]?.outcome).toBe('dropped_quiet');
    expect(dispatcher.status().quietNow).toBe(true);
    globalQuiet = { enabled: false, start: 9, end: 17 };
    expect(dispatcher.fire(red())[0]?.outcome).toBe('started');
    expect(agents.sends).toHaveLength(1);
    expect(dispatcher.status().recentDrops.map((d) => d.outcome)).toEqual([
      'dropped_quiet',
      'dropped_quiet',
    ]);
  });

  it('never while the room shows "usage limit reached": dropped, logged, and nothing is drawn', () => {
    const w = wf([agent('a', A, 'x')]);
    armIt(w.id, 1, 5);
    usageLimited = true;
    expect(dispatcher.fire(red())[0]?.outcome).toBe('dropped_usage_limit');
    expect(agents.sends).toHaveLength(0);
    expect(dispatcher.status().usageLimited).toBe(true);
    usageLimited = false;
    expect(dispatcher.fire(red())[0]?.outcome).toBe('started');
  });

  it('a workflow that can no longer run (its agent was removed) is dropped as invalid, not run', () => {
    const w = wf([agent('a', B, 'x')]);
    armIt(w.id, 1, 5);
    agents.remove(B);
    const [event] = dispatcher.fire(red());
    expect(event?.outcome).toBe('dropped_invalid');
    expect(agents.sends).toHaveLength(0);
  });

  it('tool requests are never auto-approved: the armed run only waits (nothing here can answer a card)', () => {
    // The dispatcher and runner have no approval API at all: see the static guards in
    // zeroAppAiCalls.test.ts
    expect(
      Object.keys(Object.getPrototypeOf(dispatcher) as object).filter((k) =>
        /approv|answer/i.test(k),
      ),
    ).toEqual([]);
    expect(
      Object.getOwnPropertyNames(WorkflowRunner.prototype).filter((k) => /approv|answer/i.test(k)),
    ).toEqual([]);
  });
});

describe('the automation status (the always-visible counter)', () => {
  it("reports today's automated turns against the global cap, the grants and their per-day usage", () => {
    const w = wf([agent('a', A, 'x')]);
    armIt(w.id, 1, 3);
    dispatcher.fire(red());
    const status = dispatcher.status();
    expect(status).toMatchObject({
      turnsToday: 1,
      dailyCap: 40,
      armedCount: 1,
      snoozedCount: 0,
      paused: false,
    });
    expect(status.grants[0]).toMatchObject({ workflowName: 'W', turnsToday: 1, running: true });
    expect(statuses).toBeGreaterThan(0); // every change was broadcast
  });

  it('a gesture ticket for a manual run is not counted as an automated turn', () => {
    const w = wf([agent('a', A, 'x')], { kind: 'manual' });
    const check2 = runner.canStart(w.id, 'go');
    if (!check2.ok) throw new Error(check2.error);
    runner.start(w.id, 'go', [mintTicket('workflow-step')]);
    expect(agents.ticketLog.map((t) => t.kind)).toEqual(['gesture']);
    expect(dispatcher.status().turnsToday).toBe(0);
  });

  it('survives hand-edited rows: a grant row for a deleted workflow is not shown', () => {
    const w = wf([agent('a', A, 'x')]);
    armIt(w.id);
    db.exec('PRAGMA foreign_keys = OFF');
    db.run('DELETE FROM workflows WHERE id = ?', [w.id]);
    db.exec('PRAGMA foreign_keys = ON');
    expect(dispatcher.status().grants).toEqual([]);
  });
});
