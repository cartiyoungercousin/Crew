import { describe, expect, it } from 'vitest';
import { EventScript } from './runFixture';
import {
  buildRunFlow,
  flowInOrder,
  flowNodes,
  formatOffset,
  formatSpan,
  groupSteps,
  groupTitle,
  outcomeText,
  type FlowCell,
  type RunFlow,
} from './runGraph';
import { RunBuilder, type RunTurn } from './runRecord';
import type { AgentEvent } from './events';

function record(script: EventScript): RunTurn {
  const first = script.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
  const builder = new RunBuilder(first, { agentName: 'Scout', roomId: null, terminal: false });
  for (const event of script.events.slice(1)) builder.push(event);
  return builder.turn;
}

const titles = (cells: readonly FlowCell[]): string[][] =>
  cells.map((cell) => cell.flatMap((entry) => entry.chain.map((n) => n.title)));

describe('formatSpan and formatOffset', () => {
  it('says a duration in the shortest plain form', () => {
    expect(formatSpan(40)).toBe('0.1 s');
    expect(formatSpan(2340)).toBe('2.3 s');
    expect(formatSpan(42_000)).toBe('42 s');
    expect(formatSpan(192_000)).toBe('3 min 12 s');
    expect(formatSpan(180_000)).toBe('3 min');
    expect(formatSpan(3_900_000)).toBe('1 h 5 min');
    expect(formatSpan(-5)).toBe('');
  });

  it('says a time into the turn as m:ss', () => {
    expect(formatOffset(0)).toBe('0:00');
    expect(formatOffset(12_400)).toBe('0:12');
    expect(formatOffset(65_000)).toBe('1:05');
    expect(formatOffset(3_725_000)).toBe('1:02:05');
  });
});

describe('buildRunFlow: the main lane', () => {
  function plainFlow(): RunFlow {
    const s = new EventScript().start('Fix the login bug');
    s.tool('Read', 'read', 'src/auth.ts', { ms: 150 });
    s.tool('Edit', 'edit', 'src/auth.ts', { ms: 600 });
    s.tool('Bash', 'command', 'npm test', {
      ms: 2500,
      ok: false,
      error: 'Exit code 1\nFAIL a.test.ts',
    });
    s.say('One test still fails.');
    s.end('done');
    return buildRunFlow(record(s));
  }

  it('is the prompt, each step in order, then how it ended', () => {
    const flow = plainFlow();
    expect(flow.prompt.title).toBe('Fix the login bug');
    expect(titles(flow.cells)).toEqual([
      ['Read auth.ts'],
      ['Edit auth.ts'],
      ['Run npm test'],
      ['Final reply'],
    ]);
    expect(flow.end).toMatchObject({ title: 'Finished', status: 'ok' });
  });

  it('shows duration, result facts and failures on the nodes', () => {
    const flow = plainFlow();
    const nodes = flowNodes(flow);
    const read = nodes.find((n) => n.title === 'Read auth.ts')!;
    expect(read).toMatchObject({ status: 'ok', icon: 'read', detail: '0.2 s' });
    const run = nodes.find((n) => n.title === 'Run npm test')!;
    expect(run).toMatchObject({ status: 'failed', icon: 'command', detail: 'Exit 1 · 2.5 s' });
    expect(nodes.find((n) => n.final)?.detail).toBe('One test still fails.');
  });

  it('marks a failure so it can stand out and has no final reply while the turn is running', () => {
    const s = new EventScript().start('Working');
    s.say('Starting.');
    s.begin('Bash', 'command', 'sleep 10');
    const flow = buildRunFlow(record(s), { now: s.now + 4000 });
    const nodes = flowNodes(flow);
    expect(nodes.some((n) => n.final)).toBe(false);
    expect(nodes.find((n) => n.title === 'Run sleep 10')).toMatchObject({
      status: 'running',
      detail: 'Running · 4.0 s',
    });
    expect(flow.end).toMatchObject({ title: 'Still running', status: 'running' });
  });

  it('shows what a stopped turn left unfinished', () => {
    const s = new EventScript().start('Stop me');
    s.tool('Read', 'read', 'a.ts');
    s.begin('Bash', 'command', 'npm run build');
    s.wait(3000).end('stopped');
    const flow = buildRunFlow(record(s));
    const nodes = flowNodes(flow);
    expect(nodes.find((n) => n.title === 'Run npm run build')).toMatchObject({
      status: 'cut',
      detail: 'Never finished',
    });
    expect(flow.end).toMatchObject({ title: 'You stopped it', status: 'neutral' });
  });

  it('says how every outcome ended', () => {
    for (const outcome of [
      'done',
      'error',
      'denied',
      'stopped',
      'interrupted',
      'running',
    ] as const) {
      expect(outcomeText(outcome).length).toBeGreaterThan(3);
    }
    const s = new EventScript().start('Oops').end('error');
    expect(buildRunFlow(record(s)).end).toMatchObject({
      title: 'Ended with an error',
      status: 'failed',
    });
  });
});

describe('buildRunFlow: approvals', () => {
  it('shows who allowed it and how long it waited as a node before the tool', () => {
    const s = new EventScript().start('Edit it');
    const { toolUseId } = s.ask('Edit', 'edit', 'src/app.ts', 'allow_once', { waitMs: 8000 });
    s.tool('Edit', 'edit', 'src/app.ts', { id: toolUseId, ms: 700 });
    s.end();
    const flow = buildRunFlow(record(s));
    expect(flow.cells).toHaveLength(1);
    const chain = flow.cells[0]![0]!.chain;
    expect(chain.map((n) => n.kind)).toEqual(['approval', 'tool']);
    expect(chain[0]).toMatchObject({
      title: 'You allowed: Edit app.ts',
      detail: 'waited 8.0 s',
      status: 'neutral',
    });
    expect(chain[1]).toMatchObject({ title: 'Edit app.ts', status: 'ok' });
  });

  it('shows a denial as one node and no tool', () => {
    const s = new EventScript().start('Push');
    s.ask('Bash', 'command', 'git push', 'deny', { waitMs: 3000 });
    s.end('denied');
    const flow = buildRunFlow(record(s));
    const chain = flow.cells[0]![0]!.chain;
    expect(chain).toHaveLength(1);
    expect(chain[0]).toMatchObject({
      kind: 'approval',
      status: 'denied',
      title: 'You denied: Run git push',
    });
    expect(flow.end.title).toBe('Stopped after a denial');
  });

  it('shows a card that is still open as waiting for you', () => {
    const s = new EventScript().start('Wait');
    s.ask('Bash', 'command', 'npm install', null);
    const flow = buildRunFlow(record(s), { now: s.now + 9000 });
    const chain = flow.cells[0]![0]!.chain;
    expect(chain[0]).toMatchObject({
      status: 'waiting',
      title: 'Waiting for you: Run npm install',
    });
    expect(chain[1]).toMatchObject({ status: 'waiting', detail: 'Waiting for your answer' });
  });

  it('shows a tool a guard rule stopped, with no approval', () => {
    const s = new EventScript().start('Guard');
    s.push('guard_block', {
      ruleId: 'x',
      reason: 'No deletes',
      tool: 'Bash',
      target: 'rm -rf dist',
    });
    s.end();
    const node = flowNodes(buildRunFlow(record(s))).find((n) => n.title === 'Run rm -rf dist')!;
    expect(node).toMatchObject({ status: 'blocked', detail: 'Stopped by a guard rule' });
  });
});

describe('buildRunFlow: helpers branch off as their own lane', () => {
  function withHelper(): RunFlow {
    const s = new EventScript().start('Research then edit');
    s.tool('Read', 'read', 'README.md');
    const h = s.helper('Research licensing', 'h1');
    s.tool('Read', 'read', 'docs/licenses.md', { parent: h });
    s.tool('WebFetch', 'web', 'https://vrm.dev/licenses', { parent: h });
    s.endHelper(h);
    s.tool('Edit', 'edit', 'src/app.ts');
    s.end();
    return buildRunFlow(record(s));
  }

  it('hangs the helper lane off the helper node and carries on after it', () => {
    const flow = withHelper();
    expect(titles(flow.cells)).toEqual([
      ['Read README.md'],
      ['Helper: Research licensing'],
      ['Edit app.ts'],
    ]);
    const helper = flow.cells[1]![0]!;
    expect(helper.chain[0]).toMatchObject({
      kind: 'helper',
      icon: 'helper',
      detail: expect.stringContaining('2 steps'),
    });
    expect(titles(helper.lane!)).toEqual([['Read licenses.md'], ['Fetch vrm.dev/licenses']]);
    expect(helper.lane![0]![0]!.chain[0]!.depth).toBe(1);
  });

  it('lists helper nodes among the nodes, in drawing order', () => {
    const order = flowNodes(withHelper()).map((n) => n.title);
    expect(order).toEqual([
      'Research then edit',
      'Read README.md',
      'Helper: Research licensing',
      'Read licenses.md',
      'Fetch vrm.dev/licenses',
      'Edit app.ts',
      'Finished',
    ]);
  });

  it('nests a helper inside a helper', () => {
    const s = new EventScript().start('Deep');
    const outer = s.helper('Outer', 'outer');
    s.tool('Read', 'read', 'a.ts', { parent: outer });
    s.begin('Agent', 'subagent', 'Inner', outer, 'inner');
    s.push('subagent_start', { subagentId: 'inner', description: 'Inner' });
    s.tool('Read', 'read', 'b.ts', { parent: 'inner' });
    s.endHelper('inner');
    s.endHelper(outer);
    s.end();
    const flow = buildRunFlow(record(s));
    const outerEntry = flow.cells[0]![0]!;
    const innerEntry = outerEntry.lane![1]![0]!;
    expect(innerEntry.chain[0]!.title).toBe('Helper: Inner');
    expect(innerEntry.chain[0]!.depth).toBe(1);
    expect(innerEntry.lane![0]![0]!.chain[0]).toMatchObject({ title: 'Read b.ts', depth: 2 });
    expect(outerEntry.chain[0]!.detail).toContain('3 steps'); // every step inside, nested ones too
  });

  it('shows a helper that failed as failed, and one with no recorded steps as a plain node', () => {
    const s = new EventScript().start('Fail');
    const h = s.helper('Doomed', 'h1');
    s.endHelper(h, false);
    const flow = buildRunFlow(record(s.end()));
    const entry = flow.cells[0]![0]!;
    expect(entry.chain[0]).toMatchObject({
      status: 'failed',
      detail: expect.stringContaining('No steps seen'),
    });
    expect(entry.lane).toBeUndefined();
  });

  it('puts a step whose helper is missing on the main lane instead of losing it', () => {
    const s = new EventScript().start('Orphan');
    s.tool('Read', 'read', 'a.ts', { parent: 'no-such-helper' });
    s.end();
    expect(titles(buildRunFlow(record(s)).cells)).toEqual([['Read a.ts']]);
  });

  it('survives steps that name each other as parents', () => {
    const turn = record(new EventScript().start('Loop').end());
    turn.steps.push(
      {
        id: 'a',
        type: 'tool',
        tool: 'Read',
        kind: 'read',
        label: 'Read a',
        at: 1,
        end: 2,
        ok: true,
        parent: 'b',
      },
      {
        id: 'b',
        type: 'tool',
        tool: 'Read',
        kind: 'read',
        label: 'Read b',
        at: 3,
        end: 4,
        ok: true,
        parent: 'a',
      },
    );
    const flow = buildRunFlow(turn);
    expect(flowNodes(flow).map((n) => n.id)).toEqual(expect.arrayContaining(['a', 'b']));
  });
});

describe('buildRunFlow: calls made at once', () => {
  it('stacks overlapping calls in one cell and keeps sequential ones apart', () => {
    const s = new EventScript().start('Parallel');
    s.tool('Read', 'read', 'first.ts', { ms: 100 });
    const a = s.begin('Grep', 'read', 'TODO');
    const b = s.begin('Read', 'read', 'b.ts');
    s.wait(150).finish(a);
    s.wait(100).finish(b);
    s.tool('Edit', 'edit', 'c.ts');
    s.end();
    const flow = buildRunFlow(record(s));
    expect(flow.cells.map((c) => c.length)).toEqual([1, 2, 1]);
    expect(titles(flow.cells)[1]).toEqual(['Search TODO', 'Read b.ts']);
  });

  it('treats a step that starts exactly when the previous one ended as the next step', () => {
    const s = new EventScript().start('Back to back');
    s.tool('Read', 'read', 'a.ts', { ms: 100 });
    s.tool('Read', 'read', 'b.ts', { ms: 100 });
    expect(buildRunFlow(record(s.end())).cells.map((c) => c.length)).toEqual([1, 1]);
  });
});

describe('buildRunFlow: collapsing long runs', () => {
  function reads(n: number, extra?: (s: EventScript) => void): EventScript {
    const s = new EventScript().start('Explore');
    for (let i = 0; i < n; i++) s.tool('Read', 'read', `src/f${i}.ts`, { ms: 100 });
    extra?.(s);
    return s.end();
  }

  it('folds a run of the same step into one node that says how many', () => {
    const flow = buildRunFlow(record(reads(12)));
    expect(flow.cells).toHaveLength(1);
    const node = flow.cells[0]![0]!.chain[0]!;
    expect(node).toMatchObject({
      kind: 'group',
      title: 'Read 12 files',
      icon: 'group',
      status: 'ok',
    });
    expect(node.detail).toBe('12 steps · 1.2 s');
    expect(node.members).toHaveLength(12);
    expect(groupSteps(flow, node).map((s) => s.label)[0]).toBe('Read f0.ts');
    // the folded steps are not nodes any more
    expect(flowNodes(flow).filter((n) => n.kind === 'tool')).toHaveLength(0);
  });

  it('keeps a short run as it is', () => {
    expect(buildRunFlow(record(reads(3))).cells).toHaveLength(3);
    expect(buildRunFlow(record(reads(4))).cells).toHaveLength(1);
  });

  it('unfolds a run the owner opened: the header stays, the steps follow', () => {
    const turn = record(reads(6));
    const folded = buildRunFlow(turn);
    const id = folded.cells[0]![0]!.chain[0]!.id;
    const open = buildRunFlow(turn, { expanded: new Set([id]) });
    expect(open.cells).toHaveLength(7);
    expect(open.cells[0]![0]!.chain[0]!.kind).toBe('group');
    expect(open.cells[1]![0]!.chain[0]!.title).toBe('Read f0.ts');
  });

  it('never folds a failure into a run: it splits the run and stands on its own', () => {
    const s = new EventScript().start('Mixed');
    for (let i = 0; i < 5; i++) s.tool('Bash', 'command', `echo ${i}`);
    s.tool('Bash', 'command', 'npm test', { ok: false, error: 'Exit code 1' });
    for (let i = 0; i < 5; i++) s.tool('Bash', 'command', `echo b${i}`);
    s.end();
    const flow = buildRunFlow(record(s));
    expect(titles(flow.cells)).toEqual([['Ran 5 commands'], ['Run npm test'], ['Ran 5 commands']]);
    expect(flowNodes(flow).find((n) => n.title === 'Run npm test')!.status).toBe('failed');
  });

  it('does not fold approvals, helpers or steps of different kinds together', () => {
    const s = new EventScript().start('Varied');
    for (let i = 0; i < 4; i++) s.tool('Edit', 'edit', `a${i}.ts`);
    const { toolUseId } = s.ask('Edit', 'edit', 'asked.ts', 'allow_once');
    s.tool('Edit', 'edit', 'asked.ts', { id: toolUseId });
    for (let i = 0; i < 4; i++) s.tool('Bash', 'command', `echo ${i}`);
    s.end();
    expect(titles(buildRunFlow(record(s)).cells)).toEqual([
      ['Edited 4 files'],
      ['You allowed: Edit asked.ts', 'Edit asked.ts'],
      ['Ran 4 commands'],
    ]);
  });

  it('folds reads and searches together when they alternate', () => {
    const s = new EventScript().start('Look around');
    for (let i = 0; i < 3; i++) {
      s.tool('Read', 'read', `f${i}.ts`);
      s.tool('Grep', 'read', `pattern${i}`);
    }
    s.end();
    expect(titles(buildRunFlow(record(s)).cells)).toEqual([['Read 3 files and 3 searches']]);
  });

  it('folds a big stack of parallel calls', () => {
    const s = new EventScript().start('Fan out');
    const ids = Array.from({ length: 8 }, (_, i) => s.begin('Read', 'read', `p${i}.ts`));
    s.wait(100);
    for (const id of ids) s.finish(id);
    s.end();
    const flow = buildRunFlow(record(s));
    expect(titles(flow.cells)).toEqual([['Read 8 files']]);
  });

  it('keeps a 250-step turn small: the picture has far fewer nodes than steps', () => {
    const s = new EventScript().start('A very long run');
    for (let i = 0; i < 250; i++) {
      s.tool(
        i % 25 === 24 ? 'Bash' : 'Read',
        i % 25 === 24 ? 'command' : 'read',
        i % 25 === 24 ? 'npm test' : `f${i}.ts`,
        { ms: 50 },
      );
    }
    s.say('Done.').end();
    const turn = record(s);
    expect(turn.steps.length).toBe(251);
    const nodes = flowNodes(buildRunFlow(turn));
    expect(nodes.length).toBeLessThan(40);
    expect(nodes.some((n) => n.kind === 'group' && n.title === 'Read 24 files')).toBe(true);
  });

  it('describes a group in words', () => {
    const turn = record(reads(4));
    expect(groupTitle(turn.steps)).toBe('Read 4 files');
    expect(groupTitle([])).toBe('Several steps');
  });
});

describe('flowInOrder', () => {
  it('walks the nodes in the order they happened, helpers interleaved, the prompt first and the end last', () => {
    const s = new EventScript().start('Interleave');
    const h = s.helper('Helper work', 'h1');
    s.wait(100);
    s.tool('Read', 'read', 'helper-file.ts', { parent: h, ms: 100 });
    s.endHelper(h);
    s.tool('Edit', 'edit', 'main.ts');
    s.end();
    const order = flowInOrder(buildRunFlow(record(s))).map((n) => n.title);
    expect(order).toEqual([
      'Interleave',
      'Helper: Helper work',
      'Read helper-file.ts',
      'Edit main.ts',
      'Finished',
    ]);
  });
});
