import { describe, expect, it } from 'vitest';
import type { AgentConfig, AgentState, PendingApproval } from './agent';
import { createAgentState } from './agentReducer';
import {
  AWAY_MIN_MS,
  RECAP_MAX_LINES,
  awayLabel,
  buildAwayRecap,
  lookStep,
  recapMayShow,
  recapReadFrom,
  shouldShowRecap,
  windowLines,
} from './awayRecap';
import type { RunExtras, TurnSummary } from './runRecord';
import { buildUpdateLines, type UpdateLine } from './updateBoard';

const MIN = 60_000;
const T0 = 10_000_000_000;

const config = (id: string, name: string): AgentConfig => ({
  id,
  name,
  role: 'Tester',
  color: '#74b9e8',
  voice: null,
  voiceMuted: false,
  workspacePath: 'C:/work/app',
  model: null,
  adapter: 'mock',
  permissionProfile: 'ask',
});
const agent = (id: string, name: string, patch: Partial<AgentState> = {}): AgentState => ({
  ...createAgentState(config(id, name)),
  ...patch,
});
const approval = (requestId: string, ts: number): PendingApproval => ({
  requestId,
  toolUseId: `t-${requestId}`,
  tool: 'Bash',
  kind: 'command',
  target: 'rm -rf secret-folder --token=hunter2',
  workspace: 'C:/work/app',
  alwaysAllowKey: null,
  dangerReason: 'Deletes files: secret-folder',
  ts,
});
const turn = (
  agentId: string,
  name: string,
  id: string,
  endMin: number,
  patch: Partial<TurnSummary> = {},
  extra?: RunExtras,
): TurnSummary => ({
  agentId,
  turnId: id,
  agentName: name,
  roomId: null,
  terminal: false,
  title: `Task ${id} PREVIEWWORD`,
  startedAt: T0 + (endMin - 3) * MIN,
  endedAt: T0 + endMin * MIN,
  outcome: 'done',
  durationMs: 3 * MIN,
  toolCount: 4,
  failedCount: 0,
  helperCount: 0,
  fileCount: 2,
  files: ['a.ts', 'b.ts'],
  ...(extra ? { extra } : {}),
  ...patch,
});

// three agents over 40 minutes
const agents = [
  agent('a1', 'Scout'),
  agent('a2', 'Pip'),
  agent('a3', 'Mika', { pendingApprovals: [approval('r1', T0 + 18 * MIN)] }),
];
const turns: TurnSummary[] = [
  turn('a1', 'Scout', 'old', -5, {}, { reply: 'OLD REPLY' }), // before the window
  turn('a1', 'Scout', 's1', 5, {}, { tests: { runs: 1, failedRuns: 0, last: 'passed' } }),
  turn('a1', 'Scout', 's2', 12, { fileCount: 3 }, { reply: 'SECRET-REPLY-TEXT' }),
  turn('a1', 'Scout', 's3', 30, { fileCount: 0 }),
  turn(
    'a2',
    'Pip',
    'p1',
    20,
    {},
    { tests: { runs: 1, failedRuns: 1, last: 'failed', failedTests: 2 } },
  ),
  turn('a2', 'Pip', 'p2', 33, { outcome: 'error' }, { error: 'boom' }),
  turn('a3', 'Mika', 'm1', 25, { outcome: 'denied' }),
  turn('a3', 'Mika', 'run', 38, { outcome: 'running', endedAt: undefined }),
];
const lines = buildUpdateLines({ turns, reviews: [], agents, rooms: [] });
const from = T0;
const to = T0 + 40 * MIN;

describe('windowLines', () => {
  it('keeps turns that ended inside (from, to], every waiting request, and drops running turns', () => {
    const got = windowLines(lines, from, to);
    expect(got.some((l) => l.key === 'turn:a1:old')).toBe(false);
    expect(got.some((l) => l.key === 'turn:a3:run')).toBe(false);
    expect(got.filter((l) => l.kind === 'needs')).toHaveLength(1);
    expect(got.filter((l) => l.kind !== 'needs')).toHaveLength(6);
  });
  it('a request that began before the window still counts while it waits', () => {
    const got = windowLines(lines, T0 + 100 * MIN, T0 + 200 * MIN);
    expect(got.map((l) => l.kind)).toEqual(['needs']);
  });
});

describe('buildAwayRecap on the 3-agents-over-40-minutes fixture', () => {
  const recap = buildAwayRecap(lines, from, to)!;
  it('has one line per agent, needs-you first, then failed, then finished', () => {
    expect(recap.lines.map((l) => l.agentName)).toEqual(['Mika', 'Pip', 'Scout']);
    expect(recap.lines.map((l) => l.kind)).toEqual(['needs', 'failed', 'done']);
    expect(recap.heading).toBe('While you were away (40 m)');
  });
  it('counts equal the update lines of the same window', () => {
    const w = windowLines(lines, from, to);
    const scout = w.filter((l) => l.agentId === 'a1' && l.kind === 'done');
    expect(scout).toHaveLength(3);
    expect(recap.lines[2]!.text).toBe('Scout: finished 3 turns · 5 files · tests passed');
    expect(w.filter((l) => l.agentId === 'a2' && l.kind === 'failed')).toHaveLength(2);
    expect(recap.lines[1]!.text).toBe('Pip: 2 failed · 2 files · tests failed');
    expect(recap.lines[0]!.text).toBe('Mika: waiting on you 22 m · 1 stopped');
  });
  it('opens the chat for a wait and the newest run otherwise', () => {
    expect(recap.lines[0]!.target).toEqual({ kind: 'chat', agentId: 'a3' });
    expect(recap.lines[1]!.target).toEqual({ kind: 'run', agentId: 'a2', turnId: 'p2' });
    expect(recap.lines[2]!.target).toEqual({ kind: 'run', agentId: 'a1', turnId: 's3' });
  });
  it('never carries preview, reply, title, approval or file text', () => {
    const text = JSON.stringify(recap);
    for (const bad of [
      'PREVIEWWORD',
      'SECRET-REPLY',
      'OLD REPLY',
      'boom',
      'hunter2',
      'secret-folder',
      'a.ts',
      'Task ',
    ]) {
      expect(text).not.toContain(bad);
    }
    expect(text.toLowerCase()).not.toContain('preview');
  });
});

describe('caps and ordering', () => {
  const many = (n: number): UpdateLine[] =>
    buildUpdateLines({
      turns: Array.from({ length: n }, (_, i) =>
        turn(`x${i}`, `Agent${String(i).padStart(2, '0')}`, `t${i}`, 10 + i),
      ),
      reviews: [],
      agents: [],
      rooms: [],
    });
  it('shows at most 8 lines, the last saying how many agents are left out', () => {
    const recap = buildAwayRecap(many(12), from, to)!;
    // 7 agent lines plus the "and 5 more" row the card draws: 8 rows in all
    expect(recap.lines).toHaveLength(RECAP_MAX_LINES - 1);
    expect(recap.more).toBe(5);
  });
  it('fits exactly 8 agents without an overflow note', () => {
    const recap = buildAwayRecap(many(8), from, to)!;
    expect(recap.lines).toHaveLength(8);
    expect(recap.more).toBe(0);
  });
  it('puts the longest wait first among agents that wait', () => {
    const a = [
      agent('b1', 'Zed', { pendingApprovals: [approval('r1', T0 + 30 * MIN)] }),
      agent('b2', 'Amy', { pendingApprovals: [approval('r2', T0 + 10 * MIN)] }),
    ];
    const recap = buildAwayRecap(
      buildUpdateLines({ turns: [], reviews: [], agents: a, rooms: [] }),
      from,
      to,
    )!;
    expect(recap.lines.map((l) => l.agentName)).toEqual(['Amy', 'Zed']);
  });
  it('returns null when nothing happened', () => {
    expect(buildAwayRecap([], from, to)).toBeNull();
    expect(buildAwayRecap(lines, T0 + 500 * MIN, T0 + 600 * MIN)!.lines.map((l) => l.kind)).toEqual(
      ['needs'],
    );
  });
});

describe('when the card may show', () => {
  const ok = {
    awayMs: 20 * MIN,
    lineCount: 2,
    onboardingDone: true,
    setupOpen: false,
    whatsNewShowing: false,
    modalOpen: false,
  };
  it('shows after 15 minutes with something to say', () => {
    expect(recapMayShow(ok)).toBe(true);
    expect(shouldShowRecap(AWAY_MIN_MS, 1)).toBe(true);
  });
  it('not after a short gap, an empty window, before onboarding, over What is new or a modal', () => {
    expect(recapMayShow({ ...ok, awayMs: 5 * MIN })).toBe(false);
    expect(shouldShowRecap(AWAY_MIN_MS - 1, 3)).toBe(false);
    expect(recapMayShow({ ...ok, lineCount: 0 })).toBe(false);
    expect(recapMayShow({ ...ok, onboardingDone: false })).toBe(false);
    expect(recapMayShow({ ...ok, setupOpen: true })).toBe(false);
    expect(recapMayShow({ ...ok, whatsNewShowing: true })).toBe(false);
    expect(recapMayShow({ ...ok, modalOpen: true })).toBe(false);
  });
});

describe('lookStep', () => {
  it('moves up while looking and reports a return after a long gap', () => {
    expect(lookStep(T0, T0 + 30_000, true)).toEqual({
      lastLooked: T0 + 30_000,
      returnedAfter: null,
    });
    expect(lookStep(T0, T0 + 20 * MIN, true)).toEqual({
      lastLooked: T0 + 20 * MIN,
      returnedAfter: 20 * MIN,
    });
  });
  it('stays put while not looking (blurred, hidden to the tray)', () => {
    expect(lookStep(T0, T0 + 3 * 60 * MIN, false)).toEqual({ lastLooked: T0, returnedAfter: null });
  });
});

describe('awayLabel', () => {
  it('reads like a person', () => {
    expect(awayLabel(40 * MIN)).toBe('40 m');
    expect(awayLabel(72 * MIN)).toBe('1 h 12 m');
    expect(awayLabel(120 * MIN)).toBe('2 h');
    expect(awayLabel(1000)).toBe('1 m');
  });
});

describe('recapReadFrom', () => {
  it('reaches a turn that started before midnight and ended after the owner left past midnight', () => {
    const left = new Date(2026, 11, 22, 0, 30).getTime();
    const started = new Date(2026, 11, 21, 23, 50).getTime();
    expect(recapReadFrom(left)).toBeLessThan(started);
  });
});
