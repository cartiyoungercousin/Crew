import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WorkflowRunView } from '@shared/workflow';
import { linearAgentSteps } from '@shared/workflow';
import { ManualScheduler } from '../agents/Scheduler';
import { mintTicket, spendTicket, type UserActionTicket } from '../agents/tickets';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import {
  insertRun,
  listRunEvents,
  listRunHistory,
  saveWorkflow as saveWorkflowRow,
} from '../storage/workflows';
import { STEP_START_DELAY_MS, WorkflowRunner } from './WorkflowRunner';
import { FakeAgents, FakeHandoffs, config } from './workflowTestKit';

const saveWorkflow = (
  db: Db,
  input: { name: string; steps: { agentId: string; instructionTemplate: string }[] },
) => saveWorkflowRow(db, { name: input.name, steps: linearAgentSteps(input.steps) });

let db: Db;
let agents: FakeAgents;
let handoffs: FakeHandoffs;
let clock: ManualScheduler;
let runner: WorkflowRunner;
let broadcasts: WorkflowRunView[][];
let workflowId: string;
let ids = 0;

const SCOUT = 'scout';
const WRITER = 'writer';

function makeRunner(): WorkflowRunner {
  const r = new WorkflowRunner({
    db,
    agents,
    handoffs,
    scheduler: clock,
    onChanged: (runs) => broadcasts.push(runs),
    now: () => clock.now,
    newId: () => `run-${++ids}`,
  });
  agents.runner = r;
  return r;
}

function startRun(wfId = workflowId, input = 'cats') {
  const check = runner.canStart(wfId, input);
  if (!check.ok) return check;
  const tickets = Array.from({ length: check.turns }, () => mintTicket('workflow-step'));
  return runner.start(wfId, input, tickets);
}

const run = (): WorkflowRunView => runner.list().at(-1)!;
const statuses = () => run().steps.map((s) => s.status);

beforeEach(() => {
  ids = 0;
  clock = new ManualScheduler();
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  agents = new FakeAgents();
  agents.add(config(SCOUT, 'Researcher', '#4f8cff'));
  agents.add(config(WRITER, 'Writer', '#ef5350'));
  handoffs = new FakeHandoffs();
  broadcasts = [];
  workflowId = saveWorkflow(db, {
    name: 'Research then write',
    steps: [
      { agentId: SCOUT, instructionTemplate: '' },
      { agentId: WRITER, instructionTemplate: '' },
    ],
  })!.id;
  runner = makeRunner();
});
afterEach(() => {
  runner.dispose();
  db.close();
});

describe('a two-step run', () => {
  it('starts step 1 at once (one turn), shows the preview of step 2, then hands off and starts step 2', () => {
    const started = startRun('' + workflowId, 'benefits of cats');
    expect(started.ok).toBe(true);

    // Step 1: its own ticket, the {input} default template
    expect(agents.sends).toEqual([{ agentId: SCOUT, text: 'benefits of cats', turnId: 'turn-1' }]);
    expect(statuses()).toEqual(['running', 'waiting']);
    expect(run().currentStep).toBe(0);
    // The queue view shows step 2's instruction BEFORE it runs, with a placeholder for the result
    expect(run().steps[1]?.instruction).toBe("Here is Researcher's result:\n\n(result of step 1)");
    expect(run().steps[1]?.instructionFinal).toBe(false);
    expect(run().steps[0]?.instructionFinal).toBe(true);
    expect(handoffs.list).toHaveLength(0);

    // Step 1's turn ends: its reply is captured and a workflow handoff plays. Nothing starts yet.
    agents.end(SCOUT, 'done', 'Research notes: cats purr.', 'Sources: none.');
    expect(statuses()).toEqual(['done', 'handing_off']);
    expect(agents.sends).toHaveLength(1);
    expect(handoffs.list).toEqual([
      expect.objectContaining({ from: SCOUT, to: WRITER, title: 'Research then write: step 2' }),
    ]);
    expect(run().steps[0]?.resultExcerpt).toBe('Research notes: cats purr.\n\nSources: none.');
    // The preview now has the real result (all of that turn's assistant messages, concatenated).
    expect(run().steps[1]?.instruction).toBe(
      "Here is Researcher's result:\n\nResearch notes: cats purr.\n\nSources: none.",
    );

    // The folder arrives: step 2 starts with ITS ticket and the rendered template
    handoffs.arrive();
    expect(agents.sends).toHaveLength(2);
    expect(agents.sends[1]).toEqual({
      agentId: WRITER,
      text: "Here is Researcher's result:\n\nResearch notes: cats purr.\n\nSources: none.",
      turnId: 'turn-2',
    });
    expect(statuses()).toEqual(['done', 'running']);
    expect(handoffs.list[0]?.status).toBe('started');

    agents.end(WRITER, 'done', 'A short piece about cats.');
    expect(run().status).toBe('done');
    expect(statuses()).toEqual(['done', 'done']);
    expect(run().currentStep).toBeNull();
    expect(run().finishedAt).not.toBeNull();
    expect(agents.sends).toHaveLength(2);
    expect(agents.refused).toBe(0);

    // A day later nothing else starts.
    clock.advance(24 * 60 * 60 * 1000);
    expect(agents.sends).toHaveLength(2);
  });

  it("uses each step's own template, with all four variables", () => {
    const wf = saveWorkflow(db, {
      name: 'custom',
      steps: [
        { agentId: SCOUT, instructionTemplate: 'Research {input} (step {stepNumber})' },
        {
          agentId: WRITER,
          instructionTemplate:
            'Step {stepNumber}: {previousAgent} says "{previousResult}" about {input}. {typo}',
        },
      ],
    })!;
    startRun(wf.id, 'dogs');
    expect(agents.sends[0]?.text).toBe('Research dogs (step 1)');
    agents.end(SCOUT, 'done', 'Dogs bark.');
    handoffs.arrive();
    expect(agents.sends[1]?.text).toBe('Step 2: Researcher says "Dogs bark." about dogs. {typo}');
  });

  it('persists the run and its steps as it goes', () => {
    startRun(workflowId, 'cats');
    agents.end(SCOUT, 'done', 'Research notes: cats.');
    handoffs.arrive();
    agents.end(WRITER, 'done', 'Piece.');
    const [row] = listRunHistory(db, { workflowId });
    expect(row).toMatchObject({
      id: 'run-1',
      status: 'done',
      kind: 'manual',
      turnsUsed: 2,
      worstCaseTurns: 2,
    });
    expect(row?.finishedAt).not.toBeNull();
    // The recorded events are what replay plays back: step starts, the handoff, the finish.
    const types = listRunEvents(db, 'run-1').map((e) => e.type);
    expect(types[0]).toBe('run_started');
    expect(types).toContain('handoff');
    expect(types.filter((t) => t === 'turn_started')).toHaveLength(2);
    expect(types.at(-1)).toBe('run_finished');
  });

  it('broadcasts every change', () => {
    startRun();
    const before = broadcasts.length;
    expect(before).toBeGreaterThan(0);
    agents.end(SCOUT, 'done', 'x');
    expect(broadcasts.length).toBeGreaterThan(before);
    expect(broadcasts.at(-1)?.[0]?.steps.map((s) => s.status)).toEqual(['done', 'handing_off']);
  });

  it('a very long previous result is cut by the FIXED rule (the first 8000 characters, and a marker), never summarised', () => {
    startRun();
    agents.end(SCOUT, 'done', 'x'.repeat(30_000));
    handoffs.arrive();
    const sent = agents.sends[1]?.text ?? '';
    expect(sent).toContain('x'.repeat(8000));
    expect(sent).not.toContain('x'.repeat(8001));
    expect(sent).toContain('[… 22000 more characters cut]');
  });
});

describe('busy agents and the same agent twice', () => {
  it('step 1 waits (queued) while its agent is busy, and starts 400 ms after that turn ends', () => {
    agents.setBusy(SCOUT, true);
    startRun();
    expect(agents.sends).toHaveLength(0);
    expect(statuses()).toEqual(['queued', 'waiting']);

    clock.advance(60_000);
    expect(agents.sends).toHaveLength(0); // nothing starts on a timer

    agents.setBusy(SCOUT, false);
    runner.handleEvent({
      seq: 1,
      ts: 1,
      agentId: SCOUT,
      turnId: 'owner-turn',
      type: 'turn_end',
      payload: { reason: 'done' },
    });
    expect(agents.sends).toHaveLength(0); // not inside the turn_end itself
    clock.advance(STEP_START_DELAY_MS);
    expect(agents.sends).toHaveLength(1);
    expect(statuses()).toEqual(['running', 'waiting']);
  });

  it('a step whose agent becomes busy at arrival waits for that agent to finish', () => {
    startRun();
    agents.end(SCOUT, 'done', 'result');
    agents.setBusy(WRITER, true); // the user messaged the Writer meanwhile
    handoffs.arrive();
    expect(statuses()).toEqual(['done', 'queued']);
    expect(agents.sends).toHaveLength(1);
    expect(handoffs.list[0]?.status).toBe('carrying');

    agents.setBusy(WRITER, false);
    runner.handleEvent({
      seq: 1,
      ts: 1,
      agentId: WRITER,
      turnId: 'owner-turn',
      type: 'turn_end',
      payload: { reason: 'done' },
    });
    clock.advance(STEP_START_DELAY_MS);
    expect(agents.sends).toHaveLength(2);
    expect(handoffs.list[0]?.status).toBe('started');
  });

  it('consecutive steps with the same agent skip the folder run and start directly', () => {
    const wf = saveWorkflow(db, {
      name: 'same agent',
      steps: [
        { agentId: SCOUT, instructionTemplate: 'First: {input}' },
        { agentId: SCOUT, instructionTemplate: 'Second, using {previousResult}' },
      ],
    })!;
    startRun(wf.id, 'topic');
    agents.end(SCOUT, 'done', 'draft');
    expect(handoffs.list).toHaveLength(0);
    expect(statuses()).toEqual(['done', 'queued']);
    clock.advance(STEP_START_DELAY_MS);
    expect(agents.sends.map((s) => s.text)).toEqual(['First: topic', 'Second, using draft']);
    agents.end(SCOUT, 'done', 'final');
    expect(run().status).toBe('done');
  });

  it('a turn that ends synchronously inside startTurn is still tracked', () => {
    agents.endSynchronously = 'error';
    startRun();
    expect(run().status).toBe('paused');
    expect(run().pause?.reason).toBe('step_failed');
    expect(statuses()).toEqual(['failed', 'waiting']);
  });
});

describe('a failed step', () => {
  it.each([
    ['error', /ended with an error/],
    ['denied', /request was denied/],
    ['stopped', /was stopped/],
  ] as const)('ending with %s pauses the run: nothing else starts until Retry', (reason, text) => {
    startRun();
    agents.end(SCOUT, reason, 'partial');
    expect(run().status).toBe('paused');
    expect(run().pause).toMatchObject({ reason: 'step_failed' });
    expect(run().pause?.message).toMatch(text);
    expect(run().canRetry).toBe(true);
    expect(statuses()).toEqual(['failed', 'waiting']);
    expect(handoffs.list).toHaveLength(0);
    clock.advance(24 * 60 * 60 * 1000);
    expect(agents.sends).toHaveLength(1);
    // Resume is not the answer to a failure.
    expect(runner.resume(run().id)).toMatchObject({ ok: false });
    expect(agents.sends).toHaveLength(1);
  });

  it('Retry step with ONE new ticket runs exactly one more turn, then the run continues', () => {
    startRun();
    agents.end(SCOUT, 'error');
    expect(agents.sends).toHaveLength(1);

    const check = runner.canRetry(run().id);
    expect(check).toEqual({ ok: true, position: 0, turns: 1 });
    expect(runner.retryStep(run().id, [mintTicket('workflow-retry')])).toEqual({ ok: true });
    expect(agents.sends).toHaveLength(2);
    expect(agents.sends[1]).toMatchObject({ agentId: SCOUT, text: 'cats' });
    expect(run().status).toBe('running');
    expect(statuses()).toEqual(['running', 'waiting']);

    agents.end(SCOUT, 'done', 'second try');
    handoffs.arrive();
    expect(agents.sends).toHaveLength(3);
    expect(agents.sends[2]?.text).toContain('second try');
    agents.end(WRITER, 'done', 'ok');
    expect(run().status).toBe('done');
    expect(agents.sends).toHaveLength(3);
    expect(agents.refused).toBe(0);
  });

  it('a retry with a spent or forged ticket starts nothing (and is refused by the manager)', () => {
    startRun();
    agents.end(SCOUT, 'error');
    const spent = mintTicket('workflow-retry');
    spendTicket(spent);
    runner.retryStep(run().id, [spent]);
    expect(agents.sends).toHaveLength(1);
    expect(agents.refused).toBe(1);
    expect(run().status).toBe('paused'); // failed again: still waiting for a real Retry
    expect(runner.retryStep(run().id, [{} as UserActionTicket])).toEqual({ ok: true });
    expect(agents.sends).toHaveLength(1);
    expect(runner.retryStep(run().id, [mintTicket('workflow-retry')])).toEqual({ ok: true });
    expect(agents.sends).toHaveLength(2);
  });

  it('a failure in step 2 retries step 2 with the same result from step 1, and no new folder run', () => {
    startRun();
    agents.end(SCOUT, 'done', 'notes');
    handoffs.arrive();
    agents.end(WRITER, 'error');
    expect(statuses()).toEqual(['done', 'failed']);
    expect(runner.canRetry(run().id)).toEqual({ ok: true, position: 1, turns: 1 });
    runner.retryStep(run().id, [mintTicket('workflow-retry')]);
    expect(handoffs.list).toHaveLength(1);
    expect(agents.sends).toHaveLength(3);
    expect(agents.sends[2]).toEqual({ ...agents.sends[1]!, turnId: 'turn-3' });
  });

  it('a step the manager refuses to start (e.g. too long) pauses the run; Retry can try again', () => {
    agents.failNext = 'Message is too long.';
    startRun();
    expect(agents.sends).toHaveLength(0);
    expect(run().status).toBe('paused');
    expect(run().pause?.message).toMatch(/could not start: Message is too long/);
    expect(statuses()).toEqual(['failed', 'waiting']);
    runner.retryStep(run().id, [mintTicket('workflow-retry')]);
    expect(agents.sends).toHaveLength(1);
  });

  it('nothing to retry unless the run is paused on a failure', () => {
    startRun();
    expect(runner.canRetry(run().id)).toMatchObject({ ok: false });
    expect(runner.retryStep(run().id, [mintTicket('workflow-retry')])).toMatchObject({ ok: false });
    expect(agents.sends).toHaveLength(1);
    expect(runner.canRetry('nope')).toMatchObject({ ok: false });
  });
});

describe('pause and resume', () => {
  it('the current step finishes; the next does not start (no folder run either) until Resume', () => {
    startRun();
    expect(runner.pause(run().id)).toEqual({ ok: true });
    expect(run().status).toBe('paused');
    expect(run().pause?.reason).toBe('owner');
    expect(run().canRetry).toBe(false);

    agents.end(SCOUT, 'done', 'notes'); // the current step finishes normally
    expect(statuses()).toEqual(['done', 'waiting']);
    expect(handoffs.list).toHaveLength(0);
    clock.advance(24 * 60 * 60 * 1000);
    expect(agents.sends).toHaveLength(1);

    expect(runner.resume(run().id)).toEqual({ ok: true });
    expect(run().status).toBe('running');
    expect(handoffs.list).toHaveLength(1);
    expect(agents.sends).toHaveLength(1);
    handoffs.arrive();
    expect(agents.sends).toHaveLength(2);
  });

  it('pausing while the folder is on its way: it arrives but the step waits for Resume', () => {
    startRun();
    agents.end(SCOUT, 'done', 'notes');
    runner.pause(run().id);
    handoffs.arrive();
    expect(statuses()).toEqual(['done', 'queued']);
    expect(agents.sends).toHaveLength(1);
    clock.advance(60_000);
    expect(agents.sends).toHaveLength(1);
    runner.resume(run().id);
    expect(agents.sends).toHaveLength(2);
  });

  it('a failure while paused turns the pause into a failure pause (Retry, not Resume)', () => {
    startRun();
    runner.pause(run().id);
    agents.end(SCOUT, 'error');
    expect(run().pause?.reason).toBe('step_failed');
    expect(run().canRetry).toBe(true);
  });

  it('pausing and resuming at the wrong time is refused and starts nothing', () => {
    startRun();
    expect(runner.resume(run().id)).toMatchObject({ ok: false });
    runner.pause(run().id);
    expect(runner.pause(run().id)).toMatchObject({ ok: false });
    runner.resume(run().id);
    expect(runner.resume(run().id)).toMatchObject({ ok: false });
    expect(agents.sends).toHaveLength(1);
  });
});

describe('stop', () => {
  it('discards every ticket: nothing else starts, even when the current turn ends later', () => {
    startRun();
    expect(runner.stop(run().id, false)).toEqual({ ok: true });
    expect(run().status).toBe('stopped');
    expect(agents.stops).toEqual([]);
    expect(statuses()).toEqual(['running', 'skipped']);
    expect(run().currentStep).toBeNull();

    agents.end(SCOUT, 'done', 'notes');
    expect(statuses()).toEqual(['done', 'skipped']);
    expect(handoffs.list).toHaveLength(0);
    clock.advance(24 * 60 * 60 * 1000);
    expect(agents.sends).toHaveLength(1);
    expect(run().status).toBe('stopped');
  });

  it('with the checkbox on, the current agent turn is stopped too', () => {
    startRun();
    runner.stop(run().id, true);
    expect(agents.stops).toEqual([SCOUT]);
    agents.end(SCOUT, 'stopped', 'cut off');
    expect(statuses()).toEqual(['failed', 'skipped']);
    expect(run().status).toBe('stopped');
    expect(agents.sends).toHaveLength(1);
  });

  it('cancels the folder run in flight and never starts the next step', () => {
    startRun();
    agents.end(SCOUT, 'done', 'notes');
    expect(handoffs.list[0]?.status).toBe('carrying');
    runner.stop(run().id, true);
    expect(handoffs.list[0]?.status).toBe('cancelled');
    expect(statuses()).toEqual(['done', 'skipped']);
    handoffs.arrive(); // a late arrival report changes nothing
    clock.advance(24 * 60 * 60 * 1000);
    expect(agents.sends).toHaveLength(1);
  });

  it('stopping a paused (failed) run, and stopping twice', () => {
    startRun();
    agents.end(SCOUT, 'error');
    expect(runner.stop(run().id, true)).toEqual({ ok: true });
    expect(run().status).toBe('stopped');
    expect(runner.canRetry(run().id)).toMatchObject({ ok: false });
    expect(runner.stop(run().id, true)).toMatchObject({ ok: false });
    expect(agents.sends).toHaveLength(1);
  });

  it('a queued step (agent busy) is skipped and never starts', () => {
    agents.setBusy(SCOUT, true);
    startRun();
    runner.stop(run().id, false);
    agents.setBusy(SCOUT, false);
    runner.handleEvent({
      seq: 1,
      ts: 1,
      agentId: SCOUT,
      turnId: 'owner-turn',
      type: 'turn_end',
      payload: { reason: 'done' },
    });
    clock.advance(60_000);
    expect(agents.sends).toHaveLength(0);
    expect(statuses()).toEqual(['skipped', 'skipped']);
  });
});

describe('starting a run', () => {
  it('needs input, an existing workflow, valid steps and the right number of tickets', () => {
    expect(runner.canStart(workflowId, '   ')).toMatchObject({ ok: false });
    expect(runner.canStart('missing', 'x')).toMatchObject({
      ok: false,
      error: 'That workflow is gone.',
    });
    expect(runner.canStart(workflowId, 'y'.repeat(20_001))).toMatchObject({ ok: false });
    expect(runner.start(workflowId, 'x', [mintTicket('t')])).toMatchObject({
      ok: false,
      error: expect.stringMatching(/one ticket per possible turn/),
    });
    expect(runner.list()).toHaveLength(0);
    expect(agents.sends).toHaveLength(0);
  });

  it('a step whose agent was removed blocks the run until fixed', () => {
    agents.remove(WRITER);
    const result = startRun();
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Step 2 \(step_2\): its agent was removed/),
    });
    expect(agents.sends).toHaveLength(0);
  });

  it('a workflow with no steps cannot run', () => {
    const empty = saveWorkflow(db, { name: 'empty', steps: [] })!;
    expect(runner.canStart(empty.id, 'x')).toMatchObject({
      ok: false,
      error: 'Add at least one step.',
    });
  });

  it('one run at a time per workflow, but different workflows run side by side', () => {
    startRun();
    expect(runner.canStart(workflowId, 'again')).toMatchObject({ ok: false });
    expect(runner.hasActiveRun(workflowId)).toBe(true);

    agents.add(config('editor', 'Editor', '#2fbf71'));
    const other = saveWorkflow(db, {
      name: 'other',
      steps: [{ agentId: 'editor', instructionTemplate: '' }],
    })!;
    expect(startRun(other.id, 'x')).toMatchObject({ ok: true });
    expect(runner.list().filter((r) => r.status === 'running')).toHaveLength(2);
    expect(agents.sends.map((s) => s.agentId)).toEqual([SCOUT, 'editor']);

    // Once the first one finished it can run again.
    agents.end(SCOUT, 'done', 'a');
    handoffs.arrive();
    agents.end(WRITER, 'done', 'b');
    expect(runner.hasActiveRun(workflowId)).toBe(false);
    expect(startRun()).toMatchObject({ ok: true });
  });

  it('two workflows that need the same agent queue behind each other (one turn each)', () => {
    const second = saveWorkflow(db, {
      name: 'second',
      steps: [{ agentId: SCOUT, instructionTemplate: 'second: {input}' }],
    })!;
    startRun(workflowId, 'first');
    startRun(second.id, 'second');
    expect(agents.sends.map((s) => s.text)).toEqual(['first']); // the second waits: Researcher is busy
    agents.end(SCOUT, 'done', 'a');
    expect(agents.sends).toHaveLength(1);
    clock.advance(STEP_START_DELAY_MS);
    expect(agents.sends.map((s) => s.text)).toEqual(['first', 'second: second']);
  });
});

describe('the agent list changes', () => {
  it('removing an agent the run still needs stops the run', () => {
    startRun();
    agents.end(SCOUT, 'done', 'notes');
    agents.remove(WRITER);
    runner.agentsChanged([SCOUT]);
    expect(run().status).toBe('stopped');
    expect(run().error).toMatch(/Writer was removed/);
    expect(handoffs.list[0]?.status).toBe('cancelled');
    expect(agents.sends).toHaveLength(1);
  });

  it('removing an agent a finished step used does nothing', () => {
    startRun();
    agents.end(SCOUT, 'done', 'notes');
    handoffs.arrive();
    agents.remove(SCOUT);
    runner.agentsChanged([WRITER]);
    expect(run().status).toBe('running');
  });
});

describe('restarting the app', () => {
  it('a run that was in progress is marked stopped and nothing is started', () => {
    startRun();
    agents.end(SCOUT, 'done', 'notes');
    const sendsBefore = agents.sends.length;
    runner.dispose();

    // "Restart": a new runner over the same database and a fresh agent set
    const freshAgents = new FakeAgents();
    freshAgents.add(config(SCOUT, 'Researcher', '#4f8cff'));
    freshAgents.add(config(WRITER, 'Writer', '#ef5350'));
    const fresh = new WorkflowRunner({
      db,
      agents: freshAgents,
      handoffs: new FakeHandoffs(),
      scheduler: clock,
      onChanged: () => {},
    });
    clock.advance(24 * 60 * 60 * 1000);
    expect(freshAgents.sends).toHaveLength(0);
    expect(sendsBefore).toBe(1);
    expect(fresh.list()).toEqual([]);
    expect(listRunHistory(db, { workflowId })[0]).toMatchObject({ status: 'stopped' });
    fresh.dispose();
  });

  it('also marks a run whose row was left running by an older session', () => {
    insertRun(db, {
      id: 'old',
      workflowId,
      workflowName: 'x',
      status: 'paused',
      kind: 'manual',
      grantId: null,
      triggerEventId: null,
      input: '',
      startedAt: 1,
      finishedAt: null,
      error: null,
      turnsUsed: 0,
      worstCaseTurns: 1,
      definition: '',
    });
    const again = makeRunner();
    expect(listRunHistory(db, { workflowId }).find((r) => r.id === 'old')?.status).toBe('stopped');
    again.dispose();
  });
});

describe('the view', () => {
  it('lists agent names, turn ids (for the chat tag) and finished runs of this session', () => {
    startRun();
    expect(run()).toMatchObject({
      workflowId,
      workflowName: 'Research then write',
      input: 'cats',
      status: 'running',
    });
    expect(run().steps.map((s) => [s.agentName, s.turnId])).toEqual([
      ['Researcher', 'turn-1'],
      ['Writer', null],
    ]);
  });

  it('keeps only the most recent finished runs', () => {
    for (let i = 0; i < 14; i++) {
      startRun();
      runner.stop(run().id, false);
      clock.advance(10);
    }
    expect(runner.list().length).toBe(10);
  });
});
