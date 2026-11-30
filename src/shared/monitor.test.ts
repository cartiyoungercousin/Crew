import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AgentConfig, AgentState, PendingApproval } from './agent';
import { createAgentState } from './agentReducer';
import {
  approvalSummary,
  attentionOf,
  defaultFocusAgent,
  filesChangedSummary,
  formatClock,
  hoverCardModel,
  needsYouQueue,
  pendingApprovalsOldestFirst,
  tailLines,
  testLight,
  todoProgress,
  tokenSummary,
  usageRows,
  usageTotals,
  waitedMs,
  needYouWords,
} from './monitor';

const config = (
  id: string,
  name: string,
  adapter: AgentConfig['adapter'] = 'mock',
): AgentConfig => ({
  id,
  name,
  role: 'Tester',
  color: '#74b9e8',
  voice: null,
  voiceMuted: false,
  workspacePath: 'C:/work',
  model: null,
  adapter,
  permissionProfile: 'ask',
});

const approval = (
  requestId: string,
  ts: number,
  extra: Partial<PendingApproval> = {},
): PendingApproval => ({
  requestId,
  toolUseId: `t-${requestId}`,
  tool: 'Bash',
  kind: 'command',
  target: 'npm test',
  workspace: 'C:/work',
  alwaysAllowKey: 'Bash',
  ts,
  ...extra,
});

const agent = (
  id: string,
  name: string,
  patch: Partial<AgentState> = {},
  adapter: AgentConfig['adapter'] = 'mock',
): AgentState => ({
  ...createAgentState(config(id, name, adapter)),
  ...patch,
});

describe('who needs the owner', () => {
  it('flags a pending request and an error, and nothing else', () => {
    expect(attentionOf(agent('a', 'A', { pendingApprovals: [approval('r', 1)] }))).toBe('approval');
    expect(attentionOf(agent('a', 'A', { visual: 'needs_approval' }))).toBe('approval');
    expect(attentionOf(agent('a', 'A', { visual: 'error' }))).toBe('error');
    expect(attentionOf(agent('a', 'A', { visual: 'editing' }))).toBeNull();
    expect(attentionOf(agent('a', 'A'))).toBeNull();
  });

  it('sorts the queue by the longest wait, one entry per agent, with a count', () => {
    const queue = needsYouQueue([
      agent('a', 'Ann', { pendingApprovals: [approval('r1', 5000), approval('r2', 2000)] }),
      agent('b', 'Bob', { pendingApprovals: [approval('r3', 3000)] }),
      agent('c', 'Cy'),
      agent('d', 'Dee', { pendingApprovals: [approval('r4', 1000)] }, 'external'),
    ]);
    expect(queue.map((e) => e.agentId)).toEqual(['d', 'a', 'b']);
    expect(queue[1]!.count).toBe(2);
    expect(queue[1]!.since).toBe(2000);
    expect(queue[0]!.terminal).toBe(true);
  });

  it('keeps the agents own order for equal waits', () => {
    const queue = needsYouQueue([
      agent('a', 'Ann', { pendingApprovals: [approval('r1', 10)] }),
      agent('b', 'Bob', { pendingApprovals: [approval('r2', 10)] }),
    ]);
    expect(queue.map((e) => e.agentId)).toEqual(['a', 'b']);
  });

  it('lists every pending request of every agent, oldest first', () => {
    const list = pendingApprovalsOldestFirst([
      agent('a', 'Ann', { pendingApprovals: [approval('r1', 30), approval('r2', 10)] }),
      agent('b', 'Bob', { pendingApprovals: [approval('r3', 20)] }),
    ]);
    expect(list.map((p) => p.approval.requestId)).toEqual(['r2', 'r3', 'r1']);
  });

  it('is empty when nobody waits', () => {
    expect(needsYouQueue([agent('a', 'Ann')])).toEqual([]);
    expect(pendingApprovalsOldestFirst([])).toEqual([]);
  });

  it('picks the agent to open the drawer on', () => {
    expect(defaultFocusAgent([])).toBeNull();
    const idle = agent('a', 'A');
    const busy = agent('b', 'B', { busy: true });
    const waiting = agent('c', 'C', { pendingApprovals: [approval('r', 1)] });
    const errored = agent('d', 'D', { visual: 'error' });
    expect(defaultFocusAgent([idle, busy, waiting])).toBe('c');
    expect(defaultFocusAgent([idle, errored, busy])).toBe('d');
    expect(defaultFocusAgent([idle, busy])).toBe('b');
    expect(defaultFocusAgent([idle])).toBe('a');
  });
});

describe('timers and wording', () => {
  it('formats the wait clock', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(7_400)).toBe('0:07');
    expect(formatClock(723_000)).toBe('12:03');
    expect(formatClock(3_723_000)).toBe('1:02:03');
    expect(formatClock(-5)).toBe('0:00');
    expect(waitedMs(1000, 500)).toBe(0);
  });

  it('summarises a request in a few words', () => {
    expect(approvalSummary({ tool: 'Edit', kind: 'edit', target: 'C:/work/src/app.ts' })).toBe(
      'Edit app.ts',
    );
    expect(approvalSummary({ tool: 'Write', kind: 'edit', target: '/x/report.md' })).toBe(
      'Write report.md',
    );
    expect(approvalSummary({ tool: 'Bash', kind: 'command', target: 'git   push' })).toBe(
      'Run git push',
    );
    expect(approvalSummary({ tool: 'WebFetch', kind: 'web', target: 'https://vrm.dev/en/x' })).toBe(
      'Fetch vrm.dev',
    );
    const long = approvalSummary({ tool: 'Bash', kind: 'command', target: 'x'.repeat(120) });
    expect(long.length).toBeLessThan(52);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('the hover card numbers', () => {
  it('takes the last non-empty lines of an output tail and cuts long ones', () => {
    const text = ['a', '', 'b', 'c   ', '', 'd'].join('\r\n');
    expect(tailLines(text, 3)).toEqual(['b', 'c', 'd']);
    expect(tailLines('x'.repeat(500), 8, 20)[0]!.length).toBe(20);
    expect(tailLines('')).toEqual([]);
  });

  it('summarises the files changed this turn', () => {
    const s = filesChangedSummary(
      ['C:\\w\\src\\a.ts', 'C:/w/src/a.ts', 'C:/w/b.ts', 'c.ts', 'd.ts', 'e.ts'],
      3,
    );
    expect(s.names).toEqual(['a.ts', 'b.ts', 'c.ts']);
    expect(s.extra).toBe(2);
    expect(s.total).toBe(5);
    expect(filesChangedSummary(undefined)).toEqual({ names: [], extra: 0, total: 0 });
  });

  it('describes tokens as total and new', () => {
    expect(tokenSummary({ input: 800, cacheWrite: 1200, cacheRead: 7_000, output: 900 })).toBe(
      '9.9k tokens · 2k new',
    );
    expect(tokenSummary(null)).toBeNull();
    expect(tokenSummary({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0 })).toBeNull();
  });

  it('reads the test light and the to-do progress', () => {
    expect(testLight({ lastTest: undefined })).toBe('none');
    expect(
      testLight({ lastTest: { passed: true, command: 'npm test', ts: 1, toolUseId: 't' } }),
    ).toBe('pass');
    expect(
      testLight({ lastTest: { passed: false, command: 'npm test', ts: 1, toolUseId: 't' } }),
    ).toBe('fail');
    expect(todoProgress(undefined)).toEqual({ done: 0, total: 0, percent: 0 });
    expect(
      todoProgress([
        { status: 'completed' },
        { status: 'in_progress' },
        { status: 'pending' },
        { status: 'completed' },
      ]),
    ).toEqual({
      done: 2,
      total: 4,
      percent: 50,
    });
  });

  it('builds the whole card from an agent', () => {
    const a = agent('a', 'Ann', {
      visual: 'running',
      label: 'Running `npm test`',
      taskTitle: 'Fix the login bug',
      busy: true,
      todos: [
        { content: 'Read', status: 'completed' },
        { content: 'Test', status: 'in_progress' },
      ],
      outputTail: { toolUseId: 't', tool: 'Bash', tail: 'one\ntwo\nthree', isError: false, ts: 1 },
      filesWritten: ['C:/w/src/app.ts'],
      lastTest: { passed: false, command: 'npm test', ts: 2, toolUseId: 't' },
      context: { used: 100_000, window: 200_000 },
      lastTurnUsage: { input: 100, cacheWrite: 100, cacheRead: 800, output: 50 },
      model: 'claude-sonnet-5-5',
      pendingApprovals: [approval('r2', 20), approval('r1', 10)],
    });
    const m = hoverCardModel(a);
    expect(m.action).toBe('Running `npm test`');
    expect(m.task).toBe('Fix the login bug');
    expect(m.progress.percent).toBe(50);
    expect(m.output?.lines).toEqual(['one', 'two', 'three']);
    expect(m.files.names).toEqual(['app.ts']);
    expect(m.test).toBe('fail');
    expect(m.context?.percent).toBe(50);
    expect(m.tokens).toBe('1.1k tokens · 200 new');
    expect(m.waitingSince).toBe(10);
    expect(m.approvals.map((p) => p.requestId)).toEqual(['r1', 'r2']);
  });
});

describe('usage rows', () => {
  it('adds up new and cached tokens per agent and in total', () => {
    const rows = usageRows([
      agent('a', 'Ann', {
        turnCount: 2,
        tokens: { input: 100, cacheWrite: 200, cacheRead: 1000, output: 50 },
      }),
      agent('b', 'Bob', { turnCount: 1, tokens: null, context: { used: 20_000, window: 200_000 } }),
    ]);
    expect(rows[0]).toMatchObject({
      turns: 2,
      newTokens: 300,
      cachedTokens: 1000,
      outputTokens: 50,
      context: null,
    });
    expect(rows[1]).toMatchObject({ turns: 1, newTokens: 0, cachedTokens: 0 });
    expect(rows[1]!.context?.percent).toBe(10);
    expect(usageTotals(rows)).toEqual({
      turns: 3,
      newTokens: 300,
      cachedTokens: 1000,
      outputTokens: 50,
    });
  });
});

describe('needYouWords', () => {
  it('one needs you, several need you (the status strip and the palette said "1 need you")', () => {
    expect([0, 1, 2].map((n) => `${n} ${needYouWords(n)}`)).toEqual([
      '0 need you',
      '1 needs you',
      '2 need you',
    ]);
    for (const file of ['strip/Strip.tsx', 'office/ui/nav/commands.ts', '../main/attention.ts']) {
      const text = readFileSync(join(__dirname, '../renderer', file), 'utf8');
      expect(text, file).toContain('needYouWords(');
    }
  });
});
