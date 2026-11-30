import { describe, expect, it } from 'vitest';
import { EventScript } from './runFixture';
import {
  MAX_RUN_STEPS,
  RunBuilder,
  RunTracker,
  runSearchText,
  stepDuration,
  stepEnd,
  stepFailed,
  stepWait,
  summarizeRun,
  type RunTurn,
} from './runRecord';
import type { AgentEvent } from './events';

const META = { agentName: 'Scout', roomId: 'room-1', terminal: false };

function record(script: EventScript): RunTurn {
  const first = script.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
  const builder = new RunBuilder(first, META);
  for (const event of script.events.slice(1)) builder.push(event);
  return builder.turn;
}

describe('RunBuilder: a plain turn', () => {
  function plain(): RunTurn {
    const s = new EventScript().start('Fix the login bug\nit fails on Safari');
    s.wait(400).tool('Read', 'read', 'src/auth.ts', {
      ms: 150,
      output: '   1→a\n   2→b\n  40→end',
    });
    s.wait(300).tool('Edit', 'edit', 'src/auth.ts', { ms: 600 });
    s.push('file_write', { path: 'src/auth.ts' });
    s.wait(200).tool('Bash', 'command', 'npm test', {
      ms: 2500,
      ok: false,
      error: 'Exit code 1\nFAIL src/auth.test.ts',
      output: 'FAIL src/auth.test.ts\n1 failed',
    });
    s.push('test_result', { toolUseId: 'tool-3', command: 'npm test', passed: false });
    s.wait(100).say('Fixed it, but one test still fails.');
    s.wait(50).end('done');
    return record(s);
  }

  it('keeps the owner prompt, the outcome and the times', () => {
    const turn = plain();
    expect(turn.title).toBe('Fix the login bug');
    expect(turn.prompt).toContain('it fails on Safari');
    expect(turn.outcome).toBe('done');
    expect(turn.endedAt! - turn.startedAt).toBe(400 + 150 + 300 + 600 + 200 + 2500 + 100 + 50);
    expect(turn.agentName).toBe('Scout');
    expect(turn.roomId).toBe('room-1');
  });

  it('makes one step per tool call with plain words, safe input and results as counts', () => {
    const turn = plain();
    const [read, edit, run, reply] = turn.steps;
    expect(read).toMatchObject({
      type: 'tool',
      tool: 'Read',
      label: 'Read auth.ts',
      input: 'src/auth.ts',
      ok: true,
    });
    expect(read!.facts).toMatchObject({ lines: 40 });
    expect(stepDuration(read!)).toBe(150);
    expect(edit).toMatchObject({ label: 'Edit auth.ts', ok: true });
    expect(run).toMatchObject({ label: 'Run npm test', ok: false });
    expect(run!.facts).toMatchObject({ exit: 1, tests: 'failed' });
    expect(run!.error).toBe('FAIL src/auth.test.ts');
    expect(stepFailed(run!)).toBe(true);
    expect(reply).toMatchObject({ type: 'message', label: 'Fixed it, but one test still fails.' });
    expect(turn.files).toEqual(['src/auth.ts']);
  });

  it('never keeps a tool output or a file body', () => {
    const turn = plain();
    const json = JSON.stringify(turn);
    expect(json).not.toContain('1 failed');
    expect(json).not.toContain('40→end');
  });

  it('summarises it for the history list', () => {
    const summary = summarizeRun(plain(), 0);
    expect(summary).toMatchObject({
      title: 'Fix the login bug',
      outcome: 'done',
      toolCount: 3,
      failedCount: 1,
      helperCount: 0,
      fileCount: 1,
      files: ['src/auth.ts'],
    });
    expect(summary.durationMs).toBeGreaterThan(4000);
  });

  it('searches over the prompt, the tool names, the files and the commands', () => {
    const text = runSearchText(plain());
    for (const word of [
      'fix the login bug',
      'safari',
      'read',
      'edit',
      'bash',
      'src/auth.ts',
      'npm test',
    ]) {
      expect(text, word).toContain(word);
    }
    expect(text).toBe(text.toLowerCase());
  });
});

describe('RunBuilder: secrets and size', () => {
  it('masks a secret in a command before it is stored', () => {
    const s = new EventScript().start('Deploy');
    s.tool(
      'Bash',
      'command',
      'API_KEY=sk-abcdefghijklmnopqrstuv node deploy.js\ncat ~/.ssh/id_rsa',
    );
    s.end();
    const turn = record(s);
    const run = turn.steps[0]!;
    expect(run.input).toBe('API_KEY=*** node deploy.js …');
    expect(JSON.stringify(turn)).not.toContain('sk-abcdefghij');
    expect(JSON.stringify(turn)).not.toContain('id_rsa');
  });

  it('masks a secret in the owner prompt and in an error line', () => {
    const s = new EventScript().start('Use token ghp_1234567890abcdefghijklmnopqrstuvwxyz to push');
    s.tool('Bash', 'command', 'git push', {
      ok: false,
      error: 'remote: auth failed password=hunter22',
    });
    s.end('error');
    const json = JSON.stringify(record(s));
    expect(json).not.toContain('ghp_1234567890');
    expect(json).not.toContain('hunter22');
  });

  it('keeps at most MAX_RUN_STEPS steps and counts the rest', () => {
    const s = new EventScript().start('Do a lot');
    for (let i = 0; i < MAX_RUN_STEPS + 25; i++) s.tool('Read', 'read', `src/f${i}.ts`, { ms: 1 });
    s.end();
    const turn = record(s);
    expect(turn.steps).toHaveLength(MAX_RUN_STEPS);
    expect(turn.dropped).toBe(25);
    expect(turn.outcome).toBe('done');
  });
});

describe('RunBuilder: helpers (subagents)', () => {
  it('puts the events inside a helper under it (the real stream: the helper id is the Agent call id)', () => {
    const s = new EventScript().start('Research then write');
    s.tool('Read', 'read', 'README.md');
    const helper = s.helper('Research VRM licensing', 'toolu_agent_1');
    s.wait(300).tool('Read', 'read', 'docs/licenses.md', { parent: helper });
    s.wait(300).tool('WebFetch', 'web', 'https://vrm.dev/en/licenses/?utm=1', { parent: helper });
    s.wait(100).endHelper(helper);
    s.wait(100).tool('Edit', 'edit', 'src/app.ts');
    s.end();
    const turn = record(s);

    const agent = turn.steps.find((x) => x.id === 'toolu_agent_1')!;
    expect(agent).toMatchObject({
      kind: 'subagent',
      label: 'Helper: Research VRM licensing',
      ok: true,
    });
    expect(agent.parent).toBeUndefined();
    expect(agent.helper?.ok).toBe(true);
    expect(turn.steps.filter((x) => x.parent === 'toolu_agent_1').map((x) => x.label)).toEqual([
      'Read licenses.md',
      'Fetch vrm.dev/en/licenses/',
    ]);
    // the URL kept no query string
    expect(JSON.stringify(turn)).not.toContain('utm=1');
    expect(turn.steps.find((x) => x.label === 'Edit app.ts')!.parent).toBeUndefined();
  });

  it('binds a helper whose id differs from its tool call (the practice agent), by description', () => {
    const s = new EventScript().start('Survey');
    const callA = s.begin('Agent', 'subagent', 'Survey the docs');
    const callB = s.begin('Agent', 'subagent', 'Check the licensing');
    s.wait(100);
    s.push('subagent_start', { subagentId: 'sub-b', description: 'Check the licensing' });
    s.push('subagent_start', { subagentId: 'sub-a', description: 'Survey the docs' });
    s.tool('Read', 'read', 'docs/overview.md', { parent: 'sub-a' });
    s.tool('WebSearch', 'web', 'VRM license terms', { parent: 'sub-b' });
    s.push('subagent_end', { subagentId: 'sub-a', ok: true });
    s.finish(callA);
    s.push('subagent_end', { subagentId: 'sub-b', ok: false });
    s.finish(callB, false);
    s.end();
    const turn = record(s);
    expect(turn.steps.find((x) => x.label === 'Read overview.md')!.parent).toBe(callA);
    expect(turn.steps.find((x) => x.label.startsWith('Search the web'))!.parent).toBe(callB);
    expect(turn.steps.find((x) => x.id === callB)!.helper?.ok).toBe(false);
    expect(stepEnd(turn.steps.find((x) => x.id === callA)!)).toBeGreaterThan(0);
  });

  it('nests a helper inside a helper', () => {
    const s = new EventScript().start('Deep');
    const outer = s.helper('Outer', 'outer');
    s.tool('Read', 'read', 'a.ts', { parent: outer });
    const inner = s.helper('Inner', 'inner');
    // the inner Agent call came from inside the outer helper
    const call = s.events.at(-2) as Extract<AgentEvent, { type: 'tool_start' }>;
    call.parentId = outer;
    s.tool('Read', 'read', 'b.ts', { parent: inner });
    s.endHelper(inner);
    s.endHelper(outer);
    s.end();
    const turn = record(s);
    expect(turn.steps.find((x) => x.id === 'inner')!.parent).toBe('outer');
    expect(turn.steps.find((x) => x.label === 'Read b.ts')!.parent).toBe('inner');
  });
});

describe('RunBuilder: parallel and unfinished tools', () => {
  it('keeps each tool of a batch with its own times', () => {
    const s = new EventScript().start('Read three');
    const a = s.begin('Read', 'read', 'a.ts');
    const b = s.begin('Read', 'read', 'b.ts');
    const c = s.begin('Read', 'read', 'c.ts');
    s.wait(100).finish(b);
    s.wait(100).finish(a);
    s.wait(100).finish(c);
    s.end();
    const turn = record(s);
    expect(turn.steps.map((x) => [x.label, stepDuration(x)])).toEqual([
      ['Read a.ts', 200],
      ['Read b.ts', 100],
      ['Read c.ts', 300],
    ]);
  });

  it('leaves a tool without a result unfinished when the turn is stopped', () => {
    const s = new EventScript().start('Run forever');
    s.begin('Bash', 'command', 'sleep 999');
    s.wait(5000).end('stopped');
    const turn = record(s);
    expect(turn.outcome).toBe('stopped');
    expect(turn.steps[0]!.end).toBeUndefined();
    expect(turn.steps[0]!.ok).toBeUndefined();
    expect(stepFailed(turn.steps[0]!)).toBe(false);
  });

  it('is still "running" with no turn_end', () => {
    const s = new EventScript().start('Working');
    s.tool('Read', 'read', 'a.ts');
    expect(record(s).outcome).toBe('running');
  });
});

describe('RunBuilder: approvals', () => {
  it('records who allowed, when it was asked and how long it waited', () => {
    const s = new EventScript().start('Edit it');
    const { toolUseId } = s.ask('Edit', 'edit', 'src/app.ts', 'allow_once', { waitMs: 8000 });
    s.tool('Edit', 'edit', 'src/app.ts', { id: toolUseId, ms: 700 });
    s.end();
    const turn = record(s);
    expect(turn.steps).toHaveLength(1);
    const step = turn.steps[0]!;
    expect(step.ask).toMatchObject({ decision: 'allow_once' });
    expect(stepWait(step)).toBe(8000);
    expect(step.began! - step.ask!.at).toBe(8000);
    expect(stepDuration(step)).toBe(700);
  });

  it('joins an allowed request to the tool call that follows it even when the ids differ (practice agent)', () => {
    const s = new EventScript().start('Edit it');
    s.ask('Edit', 'edit', 'src/app.ts', 'always_allow', { toolUseId: 'req-tool' });
    s.tool('Edit', 'edit', 'src/app.ts', { id: 'other-id' });
    s.end();
    const turn = record(s);
    expect(turn.steps).toHaveLength(1);
    expect(turn.steps[0]!.ask?.decision).toBe('always_allow');
    expect(turn.steps[0]!.ok).toBe(true);
  });

  it('a denied request is one step that never ran', () => {
    const s = new EventScript().start('Push');
    s.ask('Bash', 'command', 'git push', 'deny', { dangerReason: 'Pushes code to a remote' });
    s.wait(100).end('denied');
    const turn = record(s);
    expect(turn.steps).toHaveLength(1);
    const step = turn.steps[0]!;
    expect(step).toMatchObject({ denied: true, ok: false });
    expect(step.ask).toMatchObject({ decision: 'deny', danger: 'Pushes code to a remote' });
    expect(stepFailed(step)).toBe(false); // the user's choice is not a failure
    expect(turn.outcome).toBe('denied');
  });

  it('a request nobody answered stays open', () => {
    const s = new EventScript().start('Wait');
    s.ask('Bash', 'command', 'rm -rf build', null);
    s.wait(60_000).end('stopped');
    const step = record(s).steps[0]!;
    expect(step.ask?.answered).toBeUndefined();
    expect(stepWait(step)).toBeUndefined();
  });

  it('a terminal session: started, then asked, then started again after the answer', () => {
    const s = new EventScript().start('Terminal prompt');
    const id = s.begin('Bash', 'command', 'npm install');
    s.wait(200);
    s.ask('Bash', 'command', 'npm install', 'allow_once', { toolUseId: id, waitMs: 5000 });
    s.begin('Bash', 'command', 'npm install', undefined, id);
    s.wait(3000).finish(id);
    s.end();
    const turn = record(s);
    expect(turn.steps).toHaveLength(1);
    const step = turn.steps[0]!;
    expect(stepWait(step)).toBe(5000);
    expect(stepDuration(step)).toBe(3000); // measured from the second start, after the wait
  });
});

describe('RunBuilder: guard blocks, marks and notes', () => {
  it('shows a tool a guard rule stopped as a step that never ran', () => {
    const s = new EventScript().start('Clean up');
    s.push('guard_block', {
      ruleId: 'r1',
      reason: 'Deleting files is blocked here',
      tool: 'Bash',
      target: 'rm -rf /',
    });
    s.end();
    const step = record(s).steps[0]!;
    expect(step).toMatchObject({
      label: 'Run rm -rf /',
      ok: false,
      blocked: 'Deleting files is blocked here',
    });
    expect(stepFailed(step)).toBe(false);
  });

  it('keeps errors, compactions, instruction reads and notes as small marks', () => {
    const s = new EventScript().start('Marks');
    s.push('instructions_loaded', {
      path: 'C:/proj/CLAUDE.md',
      memory: 'Project',
      reason: 'session_start',
    });
    s.push('error', { message: '2 tests failed', command: 'npm test' });
    s.push('compaction', { phase: 'start' });
    s.push('compaction', { phase: 'end', preTokens: 100000 });
    s.push('note', { text: 'Waiting for you in the terminal' });
    s.end();
    const marks = record(s).steps;
    expect(marks.map((m) => [m.mark, m.label])).toEqual([
      ['instructions', 'Read CLAUDE.md'],
      ['error', '2 tests failed'],
      ['compaction', 'Context compacted'],
      ['note', 'Waiting for you in the terminal'],
    ]);
    expect(stepFailed(marks[1]!)).toBe(true);
  });

  it('ignores text a helper wrote (it is not chat) and an unknown result', () => {
    const s = new EventScript().start('Helper text');
    const h = s.helper('Think', 'h1');
    s.push('message_done', { text: 'internal helper chatter' }, h);
    s.push('tool_result', { toolUseId: 'never-started', ok: true });
    s.endHelper(h);
    s.end();
    const turn = record(s);
    expect(turn.steps.some((x) => x.type === 'message')).toBe(false);
    expect(turn.steps).toHaveLength(1);
  });
});

describe('RunTracker', () => {
  const meta = () => META;

  it('starts a builder on turn_start and routes the rest to it', () => {
    const tracker = new RunTracker(meta);
    const s = new EventScript().start('Hello');
    s.tool('Read', 'read', 'a.ts');
    s.end();
    for (const e of s.events) tracker.handle(e);
    const run = tracker.get('agent-1', 'turn-1')!;
    expect(run.turn.steps).toHaveLength(1);
    expect(run.turn.outcome).toBe('done');
    expect(tracker.running()).toEqual([]);
  });

  it('ignores events of a turn it never saw begin (a stray usage-limit event)', () => {
    const tracker = new RunTracker(meta);
    const stray = new EventScript('agent-1', 'agent-1:limit');
    stray.push('usage_limit', { status: 'rejected' });
    expect(tracker.handle(stray.events[0]!)).toBeNull();
  });

  it('keeps taking late events (a transcript reply after the turn ended) for a few recent turns', () => {
    const tracker = new RunTracker(meta);
    const s = new EventScript().start('Hi').end();
    for (const e of s.events) tracker.handle(e);
    const late = new EventScript('agent-1', 'turn-1', s.now + 50).say('Late reply').events[0]!;
    expect(tracker.handle(late)).not.toBeNull();
    expect(tracker.get('agent-1', 'turn-1')!.turn.steps.map((x) => x.type)).toEqual(['message']);
  });

  it('lists the turns still running and forgets an agent', () => {
    const tracker = new RunTracker(meta);
    for (const e of new EventScript().start('One').events) tracker.handle(e);
    expect(tracker.running()).toHaveLength(1);
    tracker.forgetAgent('agent-1');
    expect(tracker.running()).toEqual([]);
  });
});
