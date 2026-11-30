import { describe, expect, it } from 'vitest';
import {
  fixed,
  flattenSteps,
  newStep,
  normalizeSteps,
  type Step,
  type WorkflowRunStepView,
  type WorkflowRunView,
  type WorkflowStepStatus,
  type WorkflowTimelineEntry,
} from './workflow';
import { layoutBoard } from './workflowBoardLayout';
import type { RunEvent, RunEventType } from './workflowHistory';
import {
  describeEvent,
  emptyTrail,
  lastVisited,
  takenEdges,
  trailFromEvents,
  trailFromRun,
} from './workflowRunTrail';

const agent = (name: string): Step => ({
  id: '',
  name,
  kind: 'agent',
  agent: fixed('a1'),
  instruction: '',
});
const check = (name: string): Step => ({ ...(newStep('check') as Step), id: '', name });
const gate = (name: string): Step => ({ ...(newStep('gate') as Step), id: '', name });

function fixCi(): Step[] {
  const loop = {
    ...(newStep('loop') as Extract<Step, { kind: 'loop' }>),
    id: '',
    name: 'fix_loop',
    body: [agent('fix'), check('recheck')],
  };
  return normalizeSteps([check('first'), loop, gate('review')]);
}

function branching(): Step[] {
  const c = {
    ...(newStep('condition') as Extract<Step, { kind: 'condition' }>),
    id: '',
    name: 'branch',
    then: [agent('fix')],
    else: [gate('ok')],
  };
  return normalizeSteps([check('test'), c, agent('after')]);
}

const ids = (steps: Step[]) =>
  Object.fromEntries(flattenSteps(steps).map((f) => [f.step.name, f.step.id]));

let seq = 0;
const ev = (type: RunEventType, stepId: string | null, data: RunEvent['data'] = {}): RunEvent => ({
  seq: seq++,
  ts: 1000 + seq * 1000,
  type,
  stepId,
  data,
});

function runView(
  steps: Step[],
  statuses: Record<string, WorkflowStepStatus>,
  options: Partial<WorkflowRunView> & { timeline?: WorkflowTimelineEntry[] } = {},
): WorkflowRunView {
  const flat = flattenSteps(steps);
  const views: WorkflowRunStepView[] = flat.map((f) => ({
    position: f.position,
    stepId: f.step.id,
    name: f.step.name,
    kind: f.step.kind,
    depth: f.depth,
    agentId: '',
    agentName: '',
    status: statuses[f.step.name] ?? 'waiting',
    turnId: null,
    runs: 0,
    instruction: '',
    instructionFinal: false,
    resultExcerpt: '',
  }));
  return {
    id: 'r1',
    workflowId: 'w1',
    workflowName: 'Test',
    status: 'running',
    pause: null,
    input: '',
    startedAt: 0,
    finishedAt: null,
    currentStep: null,
    steps: views,
    canRetry: false,
    kind: 'manual',
    grantId: null,
    triggerEventId: null,
    turnsUsed: 0,
    worstCaseTurns: 0,
    turnBudget: 0,
    gate: null,
    timeline: [],
    ...options,
  };
}

describe('the run trail of a live run', () => {
  it('lights the current card, stamps the finished ones and leaves the rest waiting', () => {
    const steps = fixCi();
    const run = runView(
      steps,
      { first: 'done', fix_loop: 'running', fix: 'running' },
      { currentStep: 2 },
    );
    const trail = trailFromRun(run, steps);
    const n = ids(steps);
    expect(trail.marks.get(n.first!)).toBe('done');
    expect(trail.marks.get(n.fix!)).toBe('running');
    expect(trail.marks.get(n.review!)).toBe('waiting');
    expect(trail.current).toBe(n.fix);
    expect(trail.ended).toBeNull();
  });

  it('marks everything that was not reached as skipped once the run has ended', () => {
    const steps = branching();
    const run = runView(
      steps,
      { test: 'done', branch: 'done', ok: 'done', after: 'done' },
      { status: 'done' },
    );
    const trail = trailFromRun(run, steps);
    const n = ids(steps);
    expect(trail.ended).toBe('done');
    expect(trail.marks.get(n.fix!)).toBe('skipped');
    expect(trail.marks.get(n.ok!)).toBe('done');
  });

  it('reads which way a condition went from which branch ran', () => {
    const steps = branching();
    const n = ids(steps);
    const elseRun = trailFromRun(
      runView(steps, { test: 'done', branch: 'done', ok: 'waiting_owner' }),
      steps,
    );
    expect(elseRun.branchTaken.get(n.branch!)).toBe('else');
    const thenRun = trailFromRun(
      runView(steps, { test: 'done', branch: 'done', fix: 'running' }),
      steps,
    );
    expect(thenRun.branchTaken.get(n.branch!)).toBe('then');
    expect(trailFromRun(runView(steps, { test: 'running' }), steps).branchTaken.size).toBe(0);
  });

  it('knows a loop string curled back only once a body step ran on lap 2 (laps count from 1)', () => {
    const steps = fixCi();
    const m = ids(steps);
    const entry = (seq: number, stepId: string, lap: number): WorkflowTimelineEntry => ({
      seq,
      stepId,
      name: 'x',
      kind: 'agent',
      position: 0,
      lap,
      agentId: 'a1',
      status: 'done',
      startedAt: 1,
      finishedAt: 2,
      turnId: null,
      turns: 1,
      outputs: {},
    });
    const once = trailFromRun(runView(steps, {}, { timeline: [entry(1, m.fix!, 1)] }), steps);
    expect(once.looped.size).toBe(0);
    const twice = trailFromRun(
      runView(steps, {}, { timeline: [entry(1, m.fix!, 1), entry(2, m.fix!, 2)] }),
      steps,
    );
    expect(twice.looped.has(m.fix_loop!)).toBe(true);
  });

  it('keeps a failed card failed and shows a paused run as paused', () => {
    const steps = fixCi();
    const run = runView(steps, { first: 'failed' }, { status: 'paused' });
    const trail = trailFromRun(run, steps);
    expect(trail.marks.get(ids(steps).first!)).toBe('failed');
    expect(trail.paused).toBe(true);
    expect(trail.ended).toBeNull();
  });
});

describe('the run trail of a replay (recorded events, zero turns)', () => {
  const steps = branching();
  const n = ids(steps);
  const events: RunEvent[] = [
    ev('run_started', null, { kind: 'manual', steps: 4 }),
    ev('step_started', n.test!, { name: 'test', kind: 'check' }),
    ev('check', n.test!, { name: 'test', exitCode: 1, passed: false }),
    ev('step_finished', n.test!, { name: 'test', status: 'done' }),
    ev('condition', n.branch!, { name: 'branch', result: false }),
    ev('gate_opened', n.ok!, { name: 'ok', kind: 'approve' }),
    ev('gate_decided', n.ok!, { decision: 'approved', hasNote: false }),
    ev('step_started', n.after!, { name: 'after', kind: 'agent' }),
    ev('step_finished', n.after!, { name: 'after', status: 'done' }),
    ev('run_finished', null, { status: 'done', turns: 1 }),
  ];

  it('plays back frame by frame: nothing at 0, the whole run at the end', () => {
    expect(trailFromEvents(events, 0, steps).visited).toEqual([]);
    const mid = trailFromEvents(events, 3, steps);
    expect(mid.marks.get(n.test!)).toBe('running');
    expect(mid.checks.get(n.test!)).toEqual({ passed: false, exitCode: 1 });
    const gateOpen = trailFromEvents(events, 6, steps);
    expect(gateOpen.marks.get(n.ok!)).toBe('waiting_owner');
    expect(gateOpen.paused).toBe(true);
    expect(gateOpen.current).toBe(n.ok);
    const end = trailFromEvents(events, events.length, steps);
    expect(end.ended).toBe('done');
    expect(end.visited).toEqual([n.test, n.branch, n.ok, n.after]);
    expect(end.marks.get(n.fix!)).toBe('skipped');
    expect(end.marks.get(n.ok!)).toBe('done');
    expect(end.branchTaken.get(n.branch!)).toBe('else');
    expect(end.paused).toBe(false);
  });

  it('a rejected gate reads as failed and a stopped run is stopped', () => {
    const stopped: RunEvent[] = [
      ev('run_started', null),
      ev('gate_opened', n.ok!, { name: 'ok' }),
      ev('gate_decided', n.ok!, { decision: 'rejected' }),
      ev('run_finished', null, { status: 'stopped', reason: 'stopped by you' }),
    ];
    const trail = trailFromEvents(stopped, 4, steps);
    expect(trail.marks.get(n.ok!)).toBe('failed');
    expect(trail.ended).toBe('stopped');
  });

  it('ignores events of steps that are no longer in the definition', () => {
    const trail = trailFromEvents([ev('step_started', 'gone', { name: 'x' })], 1, steps);
    expect(trail.visited).toEqual([]);
    expect(trail.current).toBeNull();
  });

  it('counts loop laps and remembers that the string curled back', () => {
    const loopSteps = fixCi();
    const m = ids(loopSteps);
    const rec: RunEvent[] = [
      ev('step_started', m.fix_loop!, { name: 'fix_loop', kind: 'loop' }),
      ev('loop_lap', m.fix_loop!, { name: 'fix_loop', lap: 1, done: false }),
      ev('loop_lap', m.fix_loop!, { name: 'fix_loop', lap: 2, done: true }),
    ];
    const trail = trailFromEvents(rec, rec.length, loopSteps);
    expect(trail.laps.get(m.fix_loop!)).toBe(2);
    expect(trail.looped.has(m.fix_loop!)).toBe(true);
    expect(trailFromEvents(rec, 1, loopSteps).looped.size).toBe(0);
  });
});

describe('the highlighted trail along the strings', () => {
  it('lights only the strings of the branch that was taken', () => {
    const steps = branching();
    const n = ids(steps);
    const layout = layoutBoard(steps);
    const events: RunEvent[] = [
      ev('step_started', n.test!, {}),
      ev('step_finished', n.test!, { status: 'done' }),
      ev('condition', n.branch!, { result: false }),
      ev('step_started', n.ok!, {}),
      ev('step_finished', n.ok!, { status: 'done' }),
      ev('step_started', n.after!, {}),
    ];
    const trail = trailFromEvents(events, events.length, steps);
    const taken = takenEdges(layout.edges, trail);
    const kinds = (kind: string) => layout.edges.filter((e) => e.kind === kind);
    expect(taken.has(kinds('yes')[0]!.id)).toBe(false);
    expect(taken.has(kinds('no')[0]!.id)).toBe(true);
    const joins = kinds('join');
    expect(joins.filter((e) => taken.has(e.id))).toHaveLength(1);
    expect(joins.find((e) => taken.has(e.id))?.branch).toBe('else');
    const trigger = layout.edges.find((e) => e.fromId === 'trigger')!;
    expect(taken.has(trigger.id)).toBe(true);
    // The string from the pin to the last step was walked, the one to a step not reached is not
    expect(taken.has(layout.edges.find((e) => e.toId === n.after)!.id)).toBe(true);
  });

  it('lights nothing before the run starts, and the loop curl only once another lap began', () => {
    const steps = fixCi();
    const layout = layoutBoard(steps);
    expect(takenEdges(layout.edges, emptyTrail(steps)).size).toBe(0);
    const m = ids(steps);
    const once = trailFromEvents([ev('step_started', m.first!, {})], 1, steps);
    expect(
      takenEdges(layout.edges, once).has(layout.edges.find((e) => e.kind === 'loop')!.id),
    ).toBe(false);
    const lapped = trailFromEvents(
      [ev('step_started', m.fix_loop!, {}), ev('loop_lap', m.fix_loop!, { lap: 1, done: false })],
      2,
      steps,
    );
    expect(
      takenEdges(layout.edges, lapped).has(layout.edges.find((e) => e.kind === 'loop')!.id),
    ).toBe(true);
  });

  it('a live run gives the same strings as the replay of its events', () => {
    const steps = branching();
    const n = ids(steps);
    const layout = layoutBoard(steps);
    const live = trailFromRun(
      runView(steps, { test: 'done', branch: 'done', fix: 'running' }, { currentStep: 2 }),
      steps,
    );
    live.visited.push(n.test!, n.branch!, n.fix!);
    expect(live.branchTaken.get(n.branch!)).toBe('then');
    const taken = takenEdges(layout.edges, live);
    expect(taken.has(layout.edges.find((e) => e.kind === 'yes')!.id)).toBe(true);
    expect(taken.has(layout.edges.find((e) => e.kind === 'no')!.id)).toBe(false);
    expect(lastVisited(live)).toBe(n.fix);
  });
});

describe('describing recorded events (the replay ticker)', () => {
  it('says what each event was in words, with no reply text anywhere', () => {
    const steps = branching();
    const n = ids(steps);
    expect(describeEvent(ev('run_started', null, { kind: 'armed' }), steps)).toBe(
      'A trigger started the run',
    );
    expect(
      describeEvent(ev('check', n.test!, { name: 'test', passed: false, exitCode: 1 }), steps),
    ).toBe('test: failed (exit 1)');
    expect(describeEvent(ev('condition', n.branch!, { name: 'branch', result: true }), steps)).toBe(
      'branch: it held',
    );
    expect(describeEvent(ev('gate_decided', n.ok!, { decision: 'approved' }), steps)).toBe(
      'You decided: approved',
    );
    expect(describeEvent(ev('run_finished', null, { status: 'stopped' }), steps)).toBe(
      'The run stopped',
    );
    expect(describeEvent(ev('step_started', n.after!, {}), steps)).toBe('Started after');
  });
});
