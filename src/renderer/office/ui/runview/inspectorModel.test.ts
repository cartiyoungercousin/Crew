import { describe, expect, it } from 'vitest';
import { EventScript } from '@shared/runFixture';
import { buildRunFlow, flowNodes, type RunFlow } from '@shared/runGraph';
import { RunBuilder } from '@shared/runRecord';
import type { AgentEvent } from '@shared/events';
import { compact, inspectNode, type InspectContext } from './inspectorModel';

const ctx = (over: Partial<InspectContext> = {}): InspectContext => ({
  agentName: 'Scout',
  hasReview: true,
  expanded: new Set(),
  clock: (ts) => `t${ts % 100000}`,
  ...over,
});

function flowOf(script: EventScript, now?: number): RunFlow {
  const first = script.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
  const b = new RunBuilder(first, { agentName: 'Scout', roomId: null, terminal: false });
  for (const e of script.events.slice(1)) b.push(e);
  return buildRunFlow(b.turn, now === undefined ? {} : { now });
}

const node = (flow: RunFlow, title: string) => flowNodes(flow).find((n) => n.title === title)!;

describe('inspectNode', () => {
  function richFlow(): RunFlow {
    const s = new EventScript().start('Fix the login\nwith details');
    s.tool('Read', 'read', 'src/auth.ts', { ms: 120, output: '  1→a\n  40→end' });
    const { toolUseId } = s.ask('Edit', 'edit', 'src/auth.ts', 'allow_once', {
      waitMs: 8000,
      dangerReason: 'Outside the project',
    });
    s.tool('Edit', 'edit', 'src/auth.ts', { id: toolUseId, ms: 700 });
    s.push('file_write', { path: 'src/auth.ts' });
    s.tool('Bash', 'command', 'npm test', {
      ms: 2500,
      ok: false,
      error: 'Exit code 1\nFAIL src/auth.test.ts',
    });
    s.push('test_result', { toolUseId: 'tool-3', command: 'npm test', passed: false });
    s.say('One test still fails.');
    s.push('turn_end', {
      reason: 'done',
      usage: { input: 12_000, cacheRead: 90_000, cacheWrite: 3000, output: 1500 },
    });
    return flowOf(s);
  }

  it('says what you asked, with a link to your message', () => {
    const flow = richFlow();
    const m = inspectNode(flow, flow.prompt, ctx());
    expect(m.heading).toBe('You asked');
    expect(m.paragraph).toEqual({ label: 'Your words', text: 'Fix the login\nwith details' });
    expect(m.actions).toEqual([
      { kind: 'chat', label: 'Jump to your message', which: 'user', nth: 0 },
    ]);
  });

  it('describes a tool: the tool, the safe input, the result, the timing', () => {
    const flow = richFlow();
    const m = inspectNode(flow, node(flow, 'Read auth.ts'), ctx());
    expect(m.heading).toBe('Read auth.ts');
    const rows = Object.fromEntries(m.rows.map((r) => [r.label, r.value]));
    expect(rows.Tool).toBe('Read');
    expect(rows.Input).toBe('src/auth.ts');
    expect(rows.Result).toBe('Done');
    expect(rows['File length']).toBe('40 lines');
    expect(rows.Took).toBe('0.1 s');
    expect(rows.Started).toContain('into the turn');
    expect(m.tone).toBe('good');
  });

  it('describes a failed command with its exit code and first error line', () => {
    const flow = richFlow();
    const m = inspectNode(flow, node(flow, 'Run npm test'), ctx());
    const rows = Object.fromEntries(m.rows.map((r) => [r.label, r]));
    expect(rows.Result).toMatchObject({ value: 'Failed', tone: 'bad' });
    expect(rows['Exit code']!.value).toBe('1');
    expect(rows.Error).toMatchObject({ value: 'FAIL src/auth.test.ts', mono: true });
    expect(rows.Tests).toMatchObject({ value: 'Failed' });
    expect(m.tone).toBe('bad');
  });

  it('shows the approval: when asked, why flagged, who answered and how long it waited', () => {
    const flow = richFlow();
    const edit = inspectNode(flow, node(flow, 'Edit auth.ts'), ctx());
    const rows = Object.fromEntries(edit.rows.map((r) => [r.label, r.value]));
    expect(rows.Answer).toBe('You allowed it, after 8.0 s');
    expect(rows.Flagged).toBe('Outside the project');
    // the approval node itself
    const ask = inspectNode(flow, node(flow, 'You allowed: Edit auth.ts'), ctx());
    expect(ask.heading).toBe('Asked you first');
    expect(ask.status).toBe('You allowed it');
    expect(ask.rows.find((r) => r.label === 'Waited')!.value).toBe('8.0 s');
  });

  it('links an edit to the changes, only when the turn has a saved copy', () => {
    const flow = richFlow();
    const edit = node(flow, 'Edit auth.ts');
    expect(inspectNode(flow, edit, ctx()).actions).toEqual([
      { kind: 'diff', label: 'See what changed', path: 'src/auth.ts' },
    ]);
    expect(inspectNode(flow, edit, ctx({ hasReview: false })).actions).toEqual([]);
    expect(inspectNode(flow, node(flow, 'Read auth.ts'), ctx()).actions).toEqual([]);
  });

  it('sums up the end: outcome, time, steps, failures, tokens, files, and links to the review', () => {
    const flow = richFlow();
    const m = inspectNode(flow, flow.end, ctx());
    expect(m.heading).toBe('Finished');
    const rows = Object.fromEntries(m.rows.map((r) => [r.label, r.value]));
    expect(rows.Steps).toBe('3');
    expect(rows['Failed steps']).toBe('1');
    expect(rows.Tokens).toBe('15k new in · 90k cached · 1.5k out');
    expect(m.files).toEqual({ title: '1 file changed', paths: ['src/auth.ts'], more: 0 });
    expect(m.actions).toEqual([{ kind: 'review', label: 'Open in the Review desk' }]);
    expect(inspectNode(flow, flow.end, ctx({ hasReview: false })).actions).toEqual([]);
  });

  it('describes a reply and links to that reply in the chat', () => {
    const flow = richFlow();
    const m = inspectNode(flow, node(flow, 'Final reply'), ctx());
    expect(m.paragraph).toEqual({ label: 'Starts with', text: 'One test still fails.' });
    expect(m.actions).toEqual([
      { kind: 'chat', label: 'Jump to this reply in the chat', which: 'assistant', nth: 0 },
    ]);
  });

  it('lists the steps of a collapsed run and offers to open it', () => {
    const s = new EventScript().start('Explore');
    for (let i = 0; i < 15; i++) s.tool('Read', 'read', `f${i}.ts`);
    s.end();
    const flow = flowOf(s);
    const group = flowNodes(flow).find((n) => n.kind === 'group')!;
    const m = inspectNode(flow, group, ctx());
    expect(m.rows.find((r) => r.label === 'Steps')!.value).toBe('15');
    expect(m.list!.items).toHaveLength(12);
    expect(m.list!.more).toBe(3);
    expect(m.actions).toEqual([
      { kind: 'expand', label: 'Show each step', groupId: group.id, open: false },
    ]);
    expect(
      inspectNode(flow, group, ctx({ expanded: new Set([group.id]) })).actions[0],
    ).toMatchObject({ label: 'Fold these steps up', open: true });
  });

  it('lists what is inside a helper', () => {
    const s = new EventScript().start('Delegate');
    const h = s.helper('Survey the docs', 'h1');
    s.tool('Read', 'read', 'docs/a.md', { parent: h });
    s.tool('Bash', 'command', 'false', { parent: h, ok: false, error: 'Exit code 1' });
    s.endHelper(h);
    s.end();
    const flow = flowOf(s);
    const m = inspectNode(flow, node(flow, 'Helper: Survey the docs'), ctx());
    expect(m.rows.find((r) => r.label === 'Task')!.value).toBe('Survey the docs');
    expect(m.list!.items.map((i) => [i.label, i.tone])).toEqual([
      ['Read a.md', 'good'],
      ['Run false', 'bad'],
    ]);
  });

  it('says what happened to a request that never ran', () => {
    const s = new EventScript().start('No');
    s.ask('Bash', 'command', 'git push', 'deny');
    s.push('guard_block', {
      ruleId: 'r',
      reason: 'No deletes here',
      tool: 'Bash',
      target: 'rm -rf dist',
    });
    s.end('denied');
    const flow = flowOf(s);
    const ask = inspectNode(flow, node(flow, 'You denied: Run git push'), ctx());
    expect(ask.tone).toBe('warn');
    const guard = inspectNode(flow, node(flow, 'Run rm -rf dist'), ctx());
    expect(guard.rows.find((r) => r.label === 'Result')!.value).toBe(
      'It never ran: a guard rule stopped it',
    );
    expect(guard.rows.find((r) => r.label === 'Rule said')!.value).toBe('No deletes here');
  });

  it('says a step is still running, or never reported back', () => {
    const s = new EventScript().start('Hanging');
    s.begin('Bash', 'command', 'sleep 60');
    const running = flowOf(s, s.now + 5000);
    expect(
      inspectNode(running, node(running, 'Run sleep 60'), ctx()).rows.find(
        (r) => r.label === 'Result',
      ),
    ).toMatchObject({ value: 'Still running', tone: 'running' });
    s.wait(5000).end('stopped');
    const cut = flowOf(s);
    expect(
      inspectNode(cut, node(cut, 'Run sleep 60'), ctx()).rows.find((r) => r.label === 'Result')!
        .value,
    ).toBe('Never reported back');
  });

  it('never shows more than the safe summary: no secret, no second line of a command, no output', () => {
    const s = new EventScript().start('Deploy with key sk-abcdefghijklmnop123456');
    s.tool('Bash', 'command', 'TOKEN=abcd1234secret node deploy.js\ncat /etc/passwd', {
      output: 'SECRET OUTPUT LINE that must never be kept',
      ok: false,
      error: 'Exit code 2\npassword=hunter2 was rejected',
    });
    s.tool('Read', 'read', 'src/a.ts', { output: '   1→const apiKey = "THE-FILE-BODY"\n   9→x' });
    s.say('Done');
    s.end();
    const flow = flowOf(s);
    const all = JSON.stringify(flowNodes(flow).map((n) => inspectNode(flow, n, ctx())));
    for (const leak of [
      'abcd1234secret',
      'cat /etc/passwd',
      'SECRET OUTPUT',
      'hunter2',
      'THE-FILE-BODY',
      'sk-abcdefghij',
    ]) {
      expect(all, leak).not.toContain(leak);
    }
    expect(all).toContain('TOKEN=***');
  });
});

describe('compact', () => {
  it('shortens token counts', () => {
    expect([
      compact(950),
      compact(1000),
      compact(12_400),
      compact(15_000),
      compact(1_500_000),
    ]).toEqual(['950', '1k', '12.4k', '15k', '1.5M']);
  });
});
