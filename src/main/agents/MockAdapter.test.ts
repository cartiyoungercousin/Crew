import { beforeEach, describe, expect, it } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import type { ApprovalDecision, RawAgentEvent } from '@shared/events';
import { reduceAgent, createAgentState } from '@shared/agentReducer';
import type { AgentEvent } from '@shared/events';
import type { AgentState, VisualState } from '@shared/agent';
import { MockAdapter } from './MockAdapter';
import { ManualScheduler } from './Scheduler';
import { pickScript, reportPath } from './mockScripts';

const config: AgentConfig = {
  id: 'a1',
  name: 'Scout',
  role: 'Researcher',
  color: '#4f8cff',
  voice: null,
  voiceMuted: false,
  workspacePath: '/ws/scout',
  model: null,
  adapter: 'mock',
  permissionProfile: 'read_only',
};

let clock: ManualScheduler;
let events: RawAgentEvent[];
let adapter: MockAdapter;

beforeEach(() => {
  clock = new ManualScheduler();
  events = [];
  adapter = new MockAdapter(config, (e) => events.push(e), clock);
});

const types = () => events.map((e) => e.type);
const lastRequest = () => {
  const reqs = events.filter((e) => e.type === 'tool_request');
  const last = reqs.at(-1);
  if (!last || last.type !== 'tool_request') throw new Error('no tool_request yet');
  return last.payload;
};

/** Run to completion, answering every approval with `decide(target)`. Returns virtual ms spent. */
function runToEnd(decide: (target: string) => ApprovalDecision = () => 'allow_once'): number {
  for (let guard = 0; guard < 20; guard++) {
    clock.runAll();
    if (types().at(-1) === 'turn_end') return clock.now;
    const req = lastRequest();
    adapter.approve(req.requestId, decide(req.target));
  }
  throw new Error('script never finished');
}

describe('pickScript', () => {
  it('chooses by keyword, demo first', () => {
    expect(pickScript('please run the DEMO')).toBe('demo');
    expect(pickScript('show me all states')).toBe('demo');
    expect(pickScript('there is an error somewhere')).toBe('error');
    expect(pickScript('demo with an error')).toBe('demo');
    expect(pickScript('try the guard')).toBe('guard');
    expect(pickScript('show me a long plan')).toBe('longPlan');
    expect(pickScript('refactor the thing')).toBe('generic');
  });
});

describe('MockAdapter basics', () => {
  it('does nothing until send() and is deterministic with a fake clock', () => {
    expect(events).toEqual([]);
    expect(clock.pending).toBe(0);
  });

  it('emits events for its own agent and turn only', () => {
    adapter.send({ turnId: 't9', text: 'do something' });
    runToEnd();
    expect(events.every((e) => e.agentId === 'a1' && e.turnId === 't9')).toBe(true);
    // the manager (not the adapter) emits turn_start
    expect(types()).not.toContain('turn_start');
    expect(types().filter((t) => t === 'turn_end')).toHaveLength(1);
    expect(types().at(-1)).toBe('turn_end');
  });

  it('refuses to start a second turn while running', () => {
    adapter.send({ turnId: 't1', text: 'hi' });
    expect(() => adapter.send({ turnId: 't2', text: 'again' })).toThrow(/already running/);
  });

  it('can run again after finishing', () => {
    adapter.send({ turnId: 't1', text: 'hi' });
    runToEnd();
    events.length = 0;
    adapter.send({ turnId: 't2', text: 'hi' });
    runToEnd();
    expect(events.at(-1)).toMatchObject({ type: 'turn_end', turnId: 't2' });
  });
});

describe('tool_request really blocks', () => {
  it('waits forever until approve() is called', () => {
    adapter.send({ turnId: 't1', text: 'hello' });
    clock.runAll();
    expect(types().at(-1)).toBe('tool_request');
    const count = events.length;

    clock.advance(24 * 60 * 60 * 1000); // a whole day passes
    clock.runAll();
    expect(events.length).toBe(count);
    expect(clock.pending).toBe(0);
    expect(adapter.running).toBe(true);

    adapter.approve(lastRequest().requestId, 'allow_once');
    expect(types()).toContain('approval_resolved');
    clock.runAll();
    expect(types().at(-1)).toBe('turn_end');
  });

  it('ignores approvals for unknown request ids', () => {
    adapter.send({ turnId: 't1', text: 'hello' });
    clock.runAll();
    const count = events.length;
    adapter.approve('bogus', 'allow_once');
    expect(events.length).toBe(count);
    clock.runAll();
    expect(types().at(-1)).toBe('tool_request');
  });

  it('request ids are unique across requests', () => {
    adapter.send({ turnId: 't1', text: 'demo' });
    runToEnd();
    const ids = events.flatMap((e) => (e.type === 'tool_request' ? [e.payload.requestId] : []));
    expect(ids.length).toBe(2);
    expect(new Set(ids).size).toBe(2);
  });
});

describe('stop()', () => {
  it('cancels pending steps and emits turn_end stopped', () => {
    adapter.send({ turnId: 't1', text: 'hello' });
    clock.advance(500);
    adapter.stop();
    expect(events.at(-1)).toMatchObject({ type: 'turn_end', payload: { reason: 'stopped' } });
    expect(clock.pending).toBe(0);
    const count = events.length;
    clock.runAll();
    expect(events.length).toBe(count);
    expect(adapter.running).toBe(false);
  });

  it('works while blocked on an approval', () => {
    adapter.send({ turnId: 't1', text: 'hello' });
    clock.runAll();
    const req = lastRequest();
    adapter.stop();
    expect(events.at(-1)).toMatchObject({ type: 'turn_end', payload: { reason: 'stopped' } });
    adapter.approve(req.requestId, 'allow_once'); // too late: ignored
    expect(events.filter((e) => e.type === 'approval_resolved')).toHaveLength(0);
  });

  it('closes a half-streamed reply and open subagents first', () => {
    adapter.send({ turnId: 't1', text: 'demo' });
    // run until inside the subagent
    for (let i = 0; i < 2000 && !events.some((e) => e.type === 'subagent_start'); i++) {
      clock.advance(100);
      if (types().at(-1) === 'tool_request') adapter.approve(lastRequest().requestId, 'allow_once');
    }
    expect(events.some((e) => e.type === 'subagent_start')).toBe(true);
    adapter.stop();
    expect(types().slice(-2)).toEqual(['subagent_end', 'turn_end']);

    // and a half-streamed reply
    events.length = 0;
    adapter.send({ turnId: 't2', text: 'hello' });
    for (let i = 0; i < 2000 && !events.some((e) => e.type === 'message_delta'); i++) {
      clock.advance(100);
      if (types().at(-1) === 'tool_request') adapter.approve(lastRequest().requestId, 'allow_once');
    }
    adapter.stop();
    expect(types().slice(-2)).toEqual(['message_done', 'turn_end']);
  });

  it('is a no-op when idle, and dispose() emits nothing', () => {
    adapter.stop();
    expect(events).toEqual([]);
    adapter.send({ turnId: 't1', text: 'hello' });
    const count = events.length;
    adapter.dispose();
    clock.runAll();
    expect(events.length).toBe(count);
  });
});

// run a script through the real reducer and record which visual states the agent showed.
function visualsSeen(decide: (target: string) => ApprovalDecision): {
  visuals: Set<VisualState>;
  subVisuals: Set<VisualState>;
  final: AgentState;
} {
  let state: AgentState = createAgentState(config);
  const visuals = new Set<VisualState>([state.visual]);
  const subVisuals = new Set<VisualState>();
  let seq = 0;
  const sink = (e: RawAgentEvent) => {
    state = reduceAgent(state, { ...e, seq: ++seq, ts: seq } as AgentEvent);
    visuals.add(state.visual);
    state.subagents.forEach((s) => subVisuals.add(s.visual));
    events.push(e);
  };
  adapter = new MockAdapter(config, sink, clock);
  state = reduceAgent(state, {
    seq: ++seq,
    ts: seq,
    agentId: 'a1',
    turnId: 't1',
    type: 'turn_start',
    payload: { userMessage: 'demo' },
  });
  adapter.send({ turnId: 't1', text: 'demo' });
  runToEnd(decide);
  return { visuals, subVisuals, final: state };
}

describe('demo script', () => {
  it('visits every visual state (owner allows everything except git push)', () => {
    const { visuals, subVisuals, final } = visualsSeen((t) =>
      t === 'git push' ? 'deny' : 'allow_once',
    );
    for (const v of [
      'thinking',
      'reading',
      'web',
      'needs_approval',
      'editing',
      'running',
      'error',
      'subagent',
      'blocked',
      'done',
    ] as const) {
      expect(visuals, v).toContain(v);
    }
    expect(visuals).toContain('idle'); // the starting state
    expect(subVisuals).toEqual(expect.objectContaining({}));
    expect(subVisuals.has('reading')).toBe(true);
    expect(subVisuals.has('web')).toBe(true);
    expect(final.visual).toBe('done');
    expect(final.busy).toBe(false);
    expect(final.filesRead).toContain('README.md');
    expect(final.filesWritten).toEqual(['src/app.ts']);
    expect(final.messages.at(-1)?.text).toContain('did not push');
  });

  it('takes about 30-45 seconds of scripted time (excluding owner waits)', () => {
    const ms = (() => {
      adapter.send({ turnId: 't1', text: 'show me all states' });
      return runToEnd();
    })();
    expect(ms).toBeGreaterThan(25_000);
    expect(ms).toBeLessThan(45_000);
  });

  it('every step has a human-ish delay (at most 2.5 s, 3.4 s for the planning step) between events', () => {
    // Record the virtual time of each emitted event and check gaps.
    const stamps: number[] = [];
    adapter = new MockAdapter(
      config,
      (e) => {
        events.push(e);
        stamps.push(clock.now);
      },
      clock,
    );
    adapter.send({ turnId: 't1', text: 'demo' });
    runToEnd();
    const gaps = stamps.slice(1).map((t, i) => t - stamps[i]!);
    // The TodoWrite step is long on purpose: the character walks to the whiteboard during it
    expect(Math.max(...gaps)).toBeLessThanOrEqual(3400);
    expect(gaps.filter((g) => g > 2500)).toHaveLength(1);
  });

  it('allowing git push runs it', () => {
    adapter.send({ turnId: 't1', text: 'demo' });
    runToEnd();
    const commands = events.flatMap((e) =>
      e.type === 'tool_start' && e.payload.kind === 'command' ? [e.payload.target] : [],
    );
    expect(commands).toEqual(['npm test', 'npm test', 'git push']);
  });

  it('denying the edit still finishes the demo', () => {
    adapter.send({ turnId: 't1', text: 'demo' });
    runToEnd((t) => (t === 'src/app.ts' ? 'deny' : 'allow_once'));
    expect(events.filter((e) => e.type === 'file_write')).toHaveLength(0);
    expect(events.at(-1)).toMatchObject({ type: 'turn_end', payload: { reason: 'done' } });
  });

  it('subagent children carry parentId and the whole thing balances', () => {
    adapter.send({ turnId: 't1', text: 'demo' });
    runToEnd();
    const children = events.filter((e) => e.parentId === 'sub-1');
    expect(children.length).toBeGreaterThanOrEqual(3);
    expect(types().filter((t) => t === 'subagent_start')).toHaveLength(1);
    expect(types().filter((t) => t === 'subagent_end')).toHaveLength(1);
  });

  it('tells the owner to press Deny before the git push request', () => {
    adapter.send({ turnId: 't1', text: 'demo' });
    runToEnd();
    const pushIndex = events.findIndex(
      (e) => e.type === 'tool_request' && e.payload.target === 'git push',
    );
    const text = events
      .slice(0, pushIndex)
      .filter((e) => e.type === 'message_done')
      .map((e) => (e.type === 'message_done' ? e.payload.text : ''))
      .join(' ');
    expect(text).toMatch(/Deny/);
  });

  it('message_done text equals the concatenated deltas', () => {
    adapter.send({ turnId: 't1', text: 'demo' });
    runToEnd();
    let buffer = '';
    for (const e of events) {
      if (e.type === 'message_delta' && !e.parentId) buffer += e.payload.text;
      if (e.type === 'message_done') {
        expect(e.payload.text).toBe(buffer);
        buffer = '';
      }
    }
  });
});

describe('error script', () => {
  it('ends with turn_end reason error', () => {
    adapter.send({ turnId: 't1', text: 'this should cause an error' });
    const ms = runToEnd();
    expect(types()).toContain('error');
    expect(events.at(-1)).toMatchObject({ type: 'turn_end', payload: { reason: 'error' } });
    expect(ms).toBeLessThan(15_000);
  });
});

describe('generic script', () => {
  it('reads two files, asks to edit, runs passing tests, replies with a "Research notes:" first line', () => {
    adapter.send({ turnId: 't1', text: 'refactor the login form' });
    runToEnd();
    expect(events.filter((e) => e.type === 'file_read')).toHaveLength(2);
    expect(events.filter((e) => e.type === 'tool_request')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'file_write')).toHaveLength(1);
    const results = events.filter((e) => e.type === 'tool_result');
    expect(results.every((e) => e.type === 'tool_result' && e.payload.ok)).toBe(true);
    const done = events.filter((e) => e.type === 'message_done').at(-1);
    expect(done?.type === 'message_done' && done.payload.text).toMatch(
      /^Research notes: refactor the login form\n\nI updated src\/app\.ts/,
    );
    const end = events.at(-1);
    expect(end).toMatchObject({ type: 'turn_end', payload: { reason: 'done' } });
    expect(end?.type === 'turn_end' && end.payload.usage?.input).toBeGreaterThan(0);
  });

  it('denied edit ends the turn with reason denied', () => {
    adapter.send({ turnId: 't1', text: 'refactor' });
    runToEnd(() => 'deny');
    expect(events.at(-1)).toMatchObject({ type: 'turn_end', payload: { reason: 'denied' } });
    expect(events.filter((e) => e.type === 'file_write')).toHaveLength(0);
  });

  it('demo and generic put token usage on turn_end', () => {
    adapter.send({ turnId: 't1', text: 'demo' });
    runToEnd();
    const end = events.at(-1);
    expect(end?.type === 'turn_end' && end.payload.usage).toEqual({
      input: 1475,
      cacheWrite: 2212,
      cacheRead: 14745,
      output: 2210,
    });
    expect(end?.type === 'turn_end' && end.payload.contextWindow).toBe(200_000);
  });
});

describe('Phase 5 scripts: handoffs, files and subagents', () => {
  const run = (text: string, decide?: (target: string) => ApprovalDecision) => {
    adapter.send({ turnId: 'p5', text });
    runToEnd(decide);
  };

  it('picks the new scripts by keyword (a handoff message is always just acknowledged)', () => {
    expect(pickScript('please write report now')).toBe('writeReport');
    expect(pickScript('Read Report')).toBe('readReport');
    expect(pickScript('spawn a subagent')).toBe('subagents');
    expect(pickScript('demo with a subagent')).toBe('demo');
    expect(pickScript('Handoff from Scout (Researcher):\n\nwrite report and demo and error')).toBe(
      'ack',
    );
  });

  it('reportPath: an absolute path in the message wins, else report.md in the workspace', () => {
    expect(reportPath('/ws/scout', 'write report')).toMatch(/[\\/]ws[\\/]scout[\\/]report\.md$/);
    expect(reportPath('/ws/scout', 'write report C:\\shared\\out\\report.md, please')).toBe(
      'C:\\shared\\out\\report.md',
    );
    expect(reportPath('/ws/scout', 'read report /tmp/shared/r.md.')).toBe('/tmp/shared/r.md');
    expect(reportPath('/ws/scout', 'read report and/or something')).toMatch(/report\.md$/);
  });

  it('write report asks for approval, then emits tool_start Write and file_write with the path', () => {
    run('write report C:\\shared\\report.md');
    const request = events.find((e) => e.type === 'tool_request');
    expect(request).toMatchObject({ payload: { tool: 'Write', target: 'C:\\shared\\report.md' } });
    expect(events.find((e) => e.type === 'tool_start')?.payload).toMatchObject({
      tool: 'Write',
      kind: 'edit',
    });
    expect(events.find((e) => e.type === 'file_write')?.payload).toEqual({
      path: 'C:\\shared\\report.md',
    });
    expect(events.at(-1)).toMatchObject({ type: 'turn_end', payload: { reason: 'done' } });
  });

  it('write report denied writes nothing', () => {
    run('write report', () => 'deny');
    expect(types()).not.toContain('file_write');
    expect(events.at(-1)).toMatchObject({ payload: { reason: 'denied' } });
  });

  it('read report emits tool_start Read then file_read, no approval needed', () => {
    run('read report /shared/report.md');
    expect(types()).not.toContain('tool_request');
    expect(events.find((e) => e.type === 'tool_start')?.payload).toMatchObject({ tool: 'Read' });
    expect(events.find((e) => e.type === 'file_read')?.payload).toEqual({
      path: '/shared/report.md',
    });
  });

  it('a handoff message gets a short quiet acknowledgement that names the sender', () => {
    run('Handoff from Scout (Researcher):\n\nHello');
    expect(types()).not.toContain('tool_request');
    const done = events.find((e) => e.type === 'message_done');
    expect(done?.payload).toMatchObject({ text: expect.stringContaining('Got it from Scout') });
    expect(events.at(-1)).toMatchObject({ payload: { reason: 'done' } });
  });

  it('subagents runs two overlapping helpers and ends both before the turn ends', () => {
    run('use a subagent');
    const starts = events.filter((e) => e.type === 'subagent_start').map((e) => e.payload);
    const ends = events.filter((e) => e.type === 'subagent_end').map((e) => e.payload);
    expect(starts).toHaveLength(2);
    expect(ends).toHaveLength(2);
    const first = types().indexOf('subagent_end');
    const secondStart = types().lastIndexOf('subagent_start');
    expect(secondStart).toBeLessThan(first);
    expect(events.some((e) => e.parentId === 'sub-a')).toBe(true);
    expect(events.some((e) => e.parentId === 'sub-b')).toBe(true);
    expect(types().at(-1)).toBe('turn_end');
  });
});

describe('utility events in the mock scripts', () => {
  const payloads = <K extends AgentEvent['type']>(type: K) =>
    events.filter((e) => e.type === type).map((e) => e.payload) as Extract<
      RawAgentEvent,
      { type: K }
    >['payload'][];

  const reduced = (upTo: (e: RawAgentEvent) => boolean = () => true) => {
    let state: AgentState = createAgentState(config);
    state = reduceAgent(state, {
      seq: 0,
      ts: 1,
      agentId: 'a1',
      turnId: 't1',
      type: 'turn_start',
      payload: { userMessage: 'x' },
    });
    events.forEach((e, i) => {
      if (upTo(e)) state = reduceAgent(state, { ...e, seq: i + 1, ts: 2 + i } as AgentEvent);
    });
    return state;
  };

  it('"demo" shows a task list that checks off over the turn', () => {
    adapter.send({ turnId: 't1', text: 'demo' });
    runToEnd();
    const lists = payloads('todos_update').map((p) => p.todos);
    expect(lists.length).toBeGreaterThanOrEqual(4);
    expect(lists[0]).toHaveLength(4);
    const done = lists.map((l) => l.filter((t) => t.status === 'completed').length);
    expect(done).toEqual([...done].sort((a, b) => a - b));
    expect(done[0]).toBe(0);
    expect(done.at(-1)).toBe(4);
    // the planning step (TodoWrite) is what carries the first list
    const first = events.findIndex((e) => e.type === 'todos_update');
    expect(events[first - 1]).toMatchObject({ type: 'tool_start', payload: { tool: 'TodoWrite' } });
    expect(reduced().todos.every((t) => t.status === 'completed')).toBe(true);
  });

  it('"demo" runs a failing then a passing test command, with output tails', () => {
    adapter.send({ turnId: 't1', text: 'demo' });
    runToEnd();
    expect(payloads('test_result').map((r) => [r.command, r.passed])).toEqual([
      ['npm test', false],
      ['npm test', true],
    ]);
    const outputs = payloads('tool_output');
    expect(outputs[0]).toMatchObject({
      tool: 'Bash',
      isError: true,
      tail: expect.stringContaining('2 failed'),
    });
    expect(outputs[1]).toMatchObject({ isError: false, tail: expect.stringContaining('4 passed') });
    expect(reduced().lastTest?.passed).toBe(true);
  });

  it('"demo" announces the model, climbs the context and compacts once', () => {
    adapter.send({ turnId: 't1', text: 'demo' });
    runToEnd();
    expect(payloads('model_info')).toEqual([{ model: 'claude-sonnet-5-5' }]);
    const used = payloads('context_usage').map((u) => u.used);
    const start = events.findIndex((e) => e.type === 'compaction');
    const beforeCompaction = events
      .slice(0, start)
      .flatMap((e) => (e.type === 'context_usage' ? [e.payload.used] : []));
    expect(beforeCompaction).toEqual([...beforeCompaction].sort((a, b) => a - b));
    expect(Math.max(...used)).toBeGreaterThan(140_000);
    expect(payloads('compaction')).toEqual([
      { phase: 'start' },
      { phase: 'end', preTokens: 152_000 },
    ]);
    expect(used.at(-1)).toBeLessThan(Math.max(...used)); // the gauge drops after compaction
    const state = reduced();
    expect(state.compacting).toBe(false);
    expect(state.context?.window).toBe(200_000);
  });

  it('the compaction is visible while it lasts', () => {
    adapter.send({ turnId: 't1', text: 'demo' });
    runToEnd();
    const startIndex = events.findIndex((e) => e.type === 'compaction');
    expect(reduced((e) => events.indexOf(e) <= startIndex).compacting).toBe(true);
  });

  it('a denied edit and a denied push still finish the demo with utility events intact', () => {
    adapter.send({ turnId: 't1', text: 'demo' });
    runToEnd(() => 'deny');
    expect(events.at(-1)).toMatchObject({ type: 'turn_end', payload: { reason: 'done' } });
    expect(payloads('test_result')).toHaveLength(2);
  });

  it('the default script plans, runs a passing test and reports context', () => {
    adapter.send({ turnId: 't1', text: 'refactor the thing' });
    runToEnd();
    expect(payloads('todos_update').length).toBeGreaterThanOrEqual(3);
    expect(payloads('test_result')).toEqual([expect.objectContaining({ passed: true })]);
    expect(payloads('context_usage').length).toBeGreaterThan(0);
  });

  it('the error script shows a failing build with its output', () => {
    adapter.send({ turnId: 't1', text: 'an error please' });
    runToEnd();
    expect(payloads('tool_output')[0]).toMatchObject({ isError: true });
    expect(payloads('test_result')).toEqual([]);
  });
});

describe('"limit": a turn that ends on a usage limit', () => {
  it('is picked by the keyword (after demo, before error)', () => {
    expect(pickScript('hit the usage limit')).toBe('limit');
    expect(pickScript('limit error')).toBe('limit');
    expect(pickScript('demo limit')).toBe('demo');
  });

  it('warns, is rejected with a reset time, shows a clear state and never retries', () => {
    adapter.send({ turnId: 't1', text: 'limit' });
    runToEnd();
    const limits = events.flatMap((e) => (e.type === 'usage_limit' ? [e.payload] : []));
    expect(limits.map((l) => l.status)).toEqual(['warning', 'rejected']);
    expect(limits[1]?.resetsAt).toBeGreaterThan(Date.now());
    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    expect(events.at(-1)).toMatchObject({ type: 'turn_end', payload: { reason: 'error' } });
    expect(events.filter((e) => e.type === 'turn_end')).toHaveLength(1);

    let state = createAgentState(config);
    state = reduceAgent(state, {
      seq: 0,
      ts: Date.now(),
      agentId: 'a1',
      turnId: 't1',
      type: 'turn_start',
      payload: { userMessage: 'limit' },
    });
    events.forEach((e, i) => {
      state = reduceAgent(state, { ...e, seq: i + 1, ts: Date.now() } as AgentEvent);
    });
    expect(state.visual).toBe('error');
    expect(state.label).toMatch(/^Usage limit reached · resets /);
    expect(state.messages.at(-1)?.text).toMatch(/will not retry/);

    // after the turn nothing else happens, however long we wait
    const count = events.length;
    clock.advance(24 * 60 * 60 * 1000);
    clock.runAll();
    expect(events.length).toBe(count);
    expect(adapter.running).toBe(false);
  });
});
