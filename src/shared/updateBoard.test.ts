import { describe, expect, it } from 'vitest';
import type { AgentConfig, AgentState, PendingApproval } from './agent';
import { createAgentState } from './agentReducer';
import type { ReviewItem } from './review';
import type { RunExtras, TurnSummary } from './runRecord';
import type { Room } from './rooms';
import {
  EXPAND_H,
  HEADER_H,
  LINE_H,
  NO_FILTER,
  TITLE_MAX,
  UPDATE_LINE_CAP,
  buildUpdateLines,
  clipText,
  clockText,
  durationText,
  filterUpdates,
  groupUpdates,
  isFiltered,
  keepPosition,
  layoutBoard,
  lineItems,
  lineLabel,
  recentForAgent,
  reviewLine,
  testTarget,
  turnLine,
  usageLine,
  visibleItems,
  type UpdateLine,
  type WhoInfo,
} from './updateBoard';

const WHO: WhoInfo = { name: 'Scout', color: '#74b9e8', groupId: 'room-1' };

const row = (patch: Partial<TurnSummary> = {}, extra?: RunExtras): TurnSummary => ({
  agentId: 'a1',
  turnId: 't1',
  agentName: 'Scout',
  roomId: 'room-1',
  terminal: false,
  title: 'Fix login bug',
  startedAt: 1_000_000,
  endedAt: 1_000_000 + 4 * 60_000,
  outcome: 'done',
  durationMs: 4 * 60_000,
  toolCount: 9,
  failedCount: 0,
  helperCount: 0,
  fileCount: 3,
  files: ['src/auth.ts', 'src/login.ts', 'src/session.ts'],
  ...(extra ? { extra } : {}),
  ...patch,
});

const config = (id: string, name: string, extra: Partial<AgentConfig> = {}): AgentConfig => ({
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
  ...extra,
});

const agent = (
  id: string,
  name: string,
  patch: Partial<AgentState> = {},
  cfg: Partial<AgentConfig> = {},
): AgentState => ({ ...createAgentState(config(id, name, cfg)), ...patch });

const approval = (
  requestId: string,
  ts: number,
  extra: Partial<PendingApproval> = {},
): PendingApproval => ({
  requestId,
  toolUseId: `t-${requestId}`,
  tool: 'Edit',
  kind: 'edit',
  target: 'C:/work/app/src/app.ts',
  workspace: 'C:/work/app',
  alwaysAllowKey: 'Edit',
  ts,
  ...extra,
});

const room = (id: string, name: string, sort: number): Room => ({
  id,
  name,
  folder: `C:/work/${id}`,
  createdAt: 1,
  git: true,
  template: 'blank',
  sort,
});

const review = (id: string, agentId: string, extra: Partial<ReviewItem> = {}): ReviewItem => ({
  id,
  agentId,
  turnId: `turn-${id}`,
  title: 'Fix the login redirect',
  files: ['a.ts', 'b.ts', 'c.ts'],
  status: 'accepted',
  createdAt: 100,
  resolvedAt: 200,
  commitSha: null,
  mergedSha: null,
  note: null,
  ...extra,
});

describe('one line per turn: what it says', () => {
  it('a finished turn: the title, the files, a passed test', () => {
    const line = turnLine(
      row({}, { tests: { runs: 2, failedRuns: 1, last: 'passed', command: 'npm test' } }),
      WHO,
    );
    expect(line.kind).toBe('done');
    expect(line.text).toBe('Fix login bug');
    expect(line.facts).toEqual(['3 files', 'tests passed']);
    expect(line.tests).toBe('passed');
    expect(line.durationMs).toBe(240_000);
    expect(line.running).toBe(false);
    expect(line.at).toBe(1_000_000 + 240_000);
    expect(line.target).toEqual({ kind: 'run', agentId: 'a1', turnId: 't1' });
  });

  it('says "1 file" for one, and nothing about files when there are none', () => {
    expect(turnLine(row({ fileCount: 1 }), WHO).facts).toEqual(['1 file']);
    expect(turnLine(row({ fileCount: 0, files: [] }), WHO).facts).toEqual([]);
  });

  it('a done turn whose last test run failed is a failure that says it ended as done, with the count and the test file', () => {
    const line = turnLine(
      row(
        {},
        {
          tests: {
            runs: 1,
            failedRuns: 1,
            last: 'failed',
            failedTests: 2,
            command: 'npx vitest run src/auth.test.ts',
          },
        },
      ),
      WHO,
    );
    expect(line.kind).toBe('failed');
    expect(line.text).toBe('Tests failed (2)');
    expect(line.facts).toEqual(['ended as done', 'auth.test.ts', '3 files']);
    expect(line.tests).toBe('failed');
  });

  it('leaves the count out when the runner did not say, and names the command when no file is in it', () => {
    const line = turnLine(
      row({}, { tests: { runs: 1, failedRuns: 1, last: 'failed', command: 'npm test' } }),
      WHO,
    );
    expect(line.text).toBe('Tests failed');
    expect(line.facts[1]).toBe('npm test');
  });

  it('a turn that went wrong: "Failed:" and the first line of the error, cut', () => {
    const line = turnLine(
      row({ outcome: 'error', fileCount: 0 }, { error: `Exit code 1 ${'x'.repeat(100)}` }),
      WHO,
    );
    expect(line.kind).toBe('failed');
    expect(line.text).toBe('Failed: Fix login bug');
    expect(line.facts).toHaveLength(1);
    expect(line.facts[0]!.length).toBeLessThanOrEqual(44);
    expect(line.facts[0]!.endsWith('…')).toBe(true);
  });

  it('an errored turn whose tests failed leads with the tests, like a finished one', () => {
    const line = turnLine(
      row(
        { outcome: 'error' },
        {
          error: 'boom',
          tests: { runs: 1, failedRuns: 1, last: 'failed', failedTests: 2, command: 'npm test' },
        },
      ),
      WHO,
    );
    expect(line.kind).toBe('failed');
    expect(line.text).toBe('Tests failed (2)');
    // it did not end as done, so the line does not say so
    expect(line.facts).toEqual(['npm test', '3 files']);
    expect(line.tests).toBe('failed');
  });

  it('a turn that was running when the app closed is "Interrupted"', () => {
    const line = turnLine(row({ outcome: 'interrupted' }), WHO);
    expect(line.kind).toBe('failed');
    expect(line.text).toBe('Interrupted: Fix login bug');
  });

  it('stopped and denied are "Stopped" lines', () => {
    expect(turnLine(row({ outcome: 'stopped' }), WHO)).toMatchObject({
      kind: 'stopped',
      text: 'Stopped: Fix login bug',
    });
    expect(turnLine(row({ outcome: 'denied' }), WHO).text).toBe(
      'Stopped after a denial: Fix login bug',
    );
  });

  it('a running turn is "Started", with no duration and a ticking time', () => {
    const line = turnLine(row({ outcome: 'running', endedAt: undefined, durationMs: 5000 }), WHO);
    expect(line.kind).toBe('started');
    expect(line.text).toBe('Started: Fix login bug');
    expect(line.running).toBe(true);
    expect(line.durationMs).toBeNull();
    expect(line.at).toBe(1_000_000);
  });

  it('notes a review that is still waiting', () => {
    expect(turnLine(row(), WHO, { pendingReview: true }).facts).toEqual([
      '3 files',
      'review waiting',
    ]);
  });

  it('cuts a long title with an ellipsis and keeps the whole one for the tooltip search', () => {
    const long =
      'Refactor the authentication flow so that sessions survive a restart and tokens rotate '.repeat(
        2,
      );
    const line = turnLine(row({ title: long }), WHO);
    expect(line.text.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(line.text.endsWith('…')).toBe(true);
    expect(line.search).toContain('sessions survive a restart');
  });

  it('keeps the agent reply and the tokens for the expand only', () => {
    const line = turnLine(
      row(
        {},
        {
          reply: 'Fixed it. The redirect now keeps the query.',
          usage: { input: 1000, cacheRead: 8000, cacheWrite: 500, output: 400 },
          model: 'claude-opus-4-5',
        },
      ),
      WHO,
    );
    expect(line.text).toBe('Fix login bug');
    expect(line.facts).not.toContain('Fixed it. The redirect now keeps the query.');
    expect(line.reply).toBe('Fixed it. The redirect now keeps the query.');
    expect(line.tokens).toBe('9.9k tokens · 1.5k new · Opus 4.5');
  });

  it('a one-line label for screen readers', () => {
    const line = turnLine(row({}, { tests: { runs: 1, failedRuns: 0, last: 'passed' } }), WHO);
    expect(lineLabel(line)).toBe('Scout, finished: Fix login bug, 3 files, tests passed');
  });
});

describe('helpers of the wording', () => {
  it('testTarget picks a test file out of a command, else the command', () => {
    expect(testTarget('npx vitest run src/shared/auth.test.ts')).toBe('auth.test.ts');
    expect(testTarget('pytest tests/test_login.py -x')).toBe('test_login.py');
    expect(testTarget('go test ./... auth_test.go')).toBe('auth_test.go');
    expect(testTarget('npm test')).toBe('npm test');
    expect(testTarget(undefined)).toBeUndefined();
    expect(testTarget(`npm test -- ${'x'.repeat(80)}`)!.length).toBeLessThanOrEqual(44);
  });

  it('clipText flattens white space and cuts at the limit', () => {
    expect(clipText('  a\n b   c ', 10)).toBe('a b c');
    expect(clipText('abcdefghij', 5)).toBe('abcd…');
  });

  it('usageLine is null with no usage and with an empty one', () => {
    expect(usageLine(undefined)).toBeNull();
    expect(usageLine({ usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 } })).toBeNull();
    expect(usageLine({ usage: { input: 100, cacheRead: 0, cacheWrite: 0, output: 50 } })).toBe(
      '150 tokens · 100 new',
    );
  });

  it('durations read short', () => {
    expect(durationText(400)).toBe('<1s');
    expect(durationText(42_000)).toBe('42s');
    expect(durationText(4 * 60_000)).toBe('4m');
    expect(durationText(4 * 60_000 + 20_000)).toBe('4m 20s');
    expect(durationText(42 * 60_000)).toBe('42m');
    expect(durationText(65 * 60_000)).toBe('1h 05m');
    expect(durationText(50 * 3_600_000)).toBe('2d');
    expect(durationText(-5)).toBe('<1s');
  });

  it('clock times are local: today by time, then yesterday, a weekday, a date', () => {
    const now = new Date(2026, 10, 23, 15, 30).getTime(); // Mon 23 Nov 2026
    const at = (d: number, h: number, m: number) => new Date(2026, 10, d, h, m).getTime();
    expect(clockText(at(23, 10, 42), now)).toBe('10:42');
    expect(clockText(at(22, 23, 59), now)).toBe('Yesterday 23:59');
    expect(clockText(at(20, 9, 5), now)).toBe('Fri 09:05');
    expect(clockText(new Date(2026, 10, 10, 9, 5).getTime(), now)).toBe('10 Nov');
  });

  it('a time just after midnight is still "today", and one just before is "yesterday"', () => {
    const now = new Date(2026, 10, 23, 0, 5).getTime();
    expect(clockText(new Date(2026, 10, 23, 0, 1).getTime(), now)).toBe('00:01');
    expect(clockText(new Date(2026, 10, 22, 23, 59).getTime(), now)).toBe('Yesterday 23:59');
  });
});

describe('review lines', () => {
  it('says what the owner did with the review', () => {
    const say = (patch: Partial<ReviewItem>) => reviewLine(review('r1', 'a1', patch), WHO, false);
    expect(say({ mergedSha: 'abc' })).toMatchObject({
      text: 'Review merged',
      facts: ['3 files'],
      kind: 'review',
    });
    expect(say({ commitSha: 'def' }).text).toBe('Review committed');
    expect(say({}).text).toBe('Review accepted');
    expect(say({ status: 'sent_back' }).text).toBe('Review sent back');
    expect(say({ status: 'discarded' }).text).toBe('Review discarded');
  });

  it('is timed when it was settled and opens the review', () => {
    const line = reviewLine(review('r1', 'a1', { resolvedAt: 555 }), WHO, false);
    expect(line.at).toBe(555);
    expect(line.target).toEqual({ kind: 'review', reviewId: 'r1' });
  });
});

describe('buildUpdateLines: every source in one list', () => {
  const rooms = [room('room-1', 'Crew site', 1), room('room-2', 'API', 2)];
  const agents = [
    agent('a1', 'Scout', {}, { roomId: 'room-1' }),
    agent('a2', 'Pip', {}, { roomId: 'room-2' }),
    agent(
      'a3',
      'Mika',
      { pendingApprovals: [approval('r9', 5000), approval('r8', 4000)] },
      { roomId: 'room-1' },
    ),
  ];

  it('puts waiting requests first (oldest first), then lines newest first, with the live names and rooms', () => {
    const lines = buildUpdateLines({
      turns: [
        row({
          agentId: 'a1',
          turnId: 't1',
          endedAt: 20_000,
          startedAt: 10_000,
          durationMs: 10_000,
        }),
        row({
          agentId: 'a2',
          turnId: 't2',
          agentName: 'old name',
          roomId: 'room-1',
          endedAt: 30_000,
          startedAt: 12_000,
          durationMs: 18_000,
        }),
      ],
      reviews: [review('r1', 'a1', { resolvedAt: 25_000 })],
      agents,
      rooms,
    });
    expect(lines.map((l) => l.key)).toEqual([
      'need:r8',
      'need:r9',
      'turn:a2:t2',
      'review:r1',
      'turn:a1:t1',
    ]);
    const pip = lines.find((l) => l.agentId === 'a2')!;
    expect(pip.agentName).toBe('Pip');
    expect(pip.groupId).toBe('room-2'); // and the agent's room now, not where the turn began
    expect(lines[0]).toMatchObject({
      kind: 'needs',
      text: 'Needs you: Edit app.ts?',
      waitingSince: 4000,
    });
    expect(lines[0]!.target).toEqual({ kind: 'chat', agentId: 'a3' });
  });

  it('a pending review is not a line: it is a fact on its turn', () => {
    const lines = buildUpdateLines({
      turns: [row({ agentId: 'a1', turnId: 'turn-r1' })],
      reviews: [review('r1', 'a1', { status: 'pending', resolvedAt: null })],
      agents: agents.slice(0, 2),
      rooms,
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]!.facts).toContain('review waiting');
  });

  it('a review of an agent that is gone is left out; a turn of one that is gone stays, by its recorded name', () => {
    const lines = buildUpdateLines({
      turns: [row({ agentId: 'gone', agentName: 'Old bot', roomId: 'room-2' })],
      reviews: [review('r2', 'gone')],
      agents: agents.slice(0, 2),
      rooms,
    });
    expect(lines.map((l) => l.key)).toEqual(['turn:gone:t1']);
    expect(lines[0]).toMatchObject({ agentName: 'Old bot', color: null, groupId: 'room-2' });
  });

  it('a terminal session no room claims goes under "sessions"; a gone room under "other"', () => {
    const term = agent(
      's1',
      'Terminal',
      {},
      { adapter: 'external', external: { cwd: 'D:/elsewhere' } as never },
    );
    const lines = buildUpdateLines({
      turns: [
        row({ agentId: 's1', turnId: 'x', terminal: true }),
        row({ agentId: 'zzz', turnId: 'y', roomId: 'deleted' }),
      ],
      reviews: [],
      agents: [term],
      rooms,
    });
    expect(lines.find((l) => l.agentId === 's1')!.groupId).toBe('sessions');
    expect(lines.find((l) => l.agentId === 'zzz')!.groupId).toBe('other');
  });

  it('caps the log at the newest lines but never drops a waiting request', () => {
    const turns = Array.from({ length: UPDATE_LINE_CAP + 40 }, (_, i) =>
      row({ turnId: `t${i}`, startedAt: i * 1000, endedAt: i * 1000 + 500, durationMs: 500 }),
    );
    const lines = buildUpdateLines({ turns, reviews: [], agents, rooms });
    expect(lines.filter((l) => l.kind !== 'needs')).toHaveLength(UPDATE_LINE_CAP);
    expect(lines.filter((l) => l.kind === 'needs')).toHaveLength(2);
    const newest = lines.find((l) => l.kind !== 'needs')!;
    expect(newest.key).toBe(`turn:a1:t${UPDATE_LINE_CAP + 39}`);
  });

  it('a turn that ends moves to the top and keeps its key; ties break by key (nothing flickers)', () => {
    const running = buildUpdateLines({
      turns: [
        row({ turnId: 'a', outcome: 'running', startedAt: 100, endedAt: undefined }),
        row({ turnId: 'b', startedAt: 50, endedAt: 90, durationMs: 40 }),
      ],
      reviews: [],
      agents: agents.slice(0, 2),
      rooms,
    });
    expect(running.map((l) => l.key)).toEqual(['turn:a1:a', 'turn:a1:b']);
    const ended = buildUpdateLines({
      turns: [
        row({ turnId: 'a', startedAt: 100, endedAt: 130, durationMs: 30 }),
        row({ turnId: 'b', startedAt: 50, endedAt: 90, durationMs: 40 }),
      ],
      reviews: [],
      agents: agents.slice(0, 2),
      rooms,
    });
    expect(ended[0]!.key).toBe('turn:a1:a');
    const tie = buildUpdateLines({
      turns: [row({ turnId: 'z', endedAt: 100 }), row({ turnId: 'm', endedAt: 100 })],
      reviews: [],
      agents: agents.slice(0, 2),
      rooms,
    });
    expect(tie.map((l) => l.key)).toEqual(['turn:a1:m', 'turn:a1:z']);
  });
});

describe('grouping and filtering', () => {
  const rooms = [room('room-1', 'Crew site', 2), room('room-2', 'API', 1)];
  const L = (key: string, patch: Partial<UpdateLine>): UpdateLine => ({
    ...turnLine(row({ turnId: key }), WHO),
    key,
    ...patch,
  });
  const lines: UpdateLine[] = [
    L('n1', {
      kind: 'needs',
      groupId: 'room-1',
      agentId: 'a3',
      agentName: 'Mika',
      text: 'Needs you: Edit app.ts?',
    }),
    L('x1', { groupId: 'room-1', at: 300 }),
    L('x2', {
      groupId: 'room-2',
      at: 200,
      agentId: 'a2',
      agentName: 'Pip',
      kind: 'failed',
      text: 'Tests failed (2)',
      facts: ['auth.test.ts'],
      search: 'pip\ntests failed (2)\nauth.test.ts',
    }),
    L('x3', { groupId: 'sessions', at: 100, terminal: true }),
    L('x4', { groupId: 'other', at: 50 }),
    L('x5', { groupId: 'room-1', at: 10 }),
  ];

  it('groups: waiting requests, rooms in the lobby order, sessions, the rest; lines keep their order', () => {
    const groups = groupUpdates(lines, rooms);
    expect(groups.map((g) => [g.id, g.kind, g.lines.map((l) => l.key)])).toEqual([
      ['needs', 'needs', ['n1']],
      ['room-2', 'room', ['x2']],
      ['room-1', 'room', ['x1', 'x5']],
      ['sessions', 'sessions', ['x3']],
      ['other', 'other', ['x4']],
    ]);
    expect(groups[1]!.name).toBe('API');
  });

  it('leaves empty groups out', () => {
    expect(groupUpdates([], rooms)).toEqual([]);
    expect(
      groupUpdates(
        lines.filter((l) => l.groupId === 'room-2'),
        rooms,
      ).map((g) => g.id),
    ).toEqual(['room-2']);
  });

  it('filters by agent, by group and by kind', () => {
    expect(filterUpdates(lines, { ...NO_FILTER, agentId: 'a2' }).map((l) => l.key)).toEqual(['x2']);
    expect(filterUpdates(lines, { ...NO_FILTER, groupId: 'room-1' }).map((l) => l.key)).toEqual([
      'n1',
      'x1',
      'x5',
    ]);
    expect(
      filterUpdates(lines, { ...NO_FILTER, kinds: new Set(['failed', 'needs']) }).map((l) => l.key),
    ).toEqual(['n1', 'x2']);
    expect(filterUpdates(lines, { ...NO_FILTER, kinds: new Set() }).length).toBe(lines.length);
  });

  it('searches every word, case-insensitively, in the name, the words, the facts and the files', () => {
    expect(filterUpdates(lines, { ...NO_FILTER, text: 'PIP failed' }).map((l) => l.key)).toEqual([
      'x2',
    ]);
    expect(filterUpdates(lines, { ...NO_FILTER, text: 'auth.test' }).map((l) => l.key)).toEqual([
      'x2',
    ]);
    expect(filterUpdates(lines, { ...NO_FILTER, text: 'pip nothing' })).toEqual([]);
    expect(filterUpdates(lines, { ...NO_FILTER, text: '   ' }).length).toBe(lines.length);
  });

  it('a search through the real lines finds a file the turn changed', () => {
    const real = [
      turnLine(row({ files: ['src/auth.ts'] }), WHO),
      turnLine(row({ turnId: 't2', files: ['README.md'] }), WHO),
    ];
    expect(filterUpdates(real, { ...NO_FILTER, text: 'src/auth' })).toHaveLength(1);
    expect(filterUpdates(real, { ...NO_FILTER, text: 'src\\auth' })).toHaveLength(1);
  });

  it('knows when a filter is on', () => {
    expect(isFiltered(NO_FILTER)).toBe(false);
    expect(isFiltered({ ...NO_FILTER, text: ' ' })).toBe(false);
    expect(isFiltered({ ...NO_FILTER, text: 'a' })).toBe(true);
    expect(isFiltered({ ...NO_FILTER, kinds: new Set(['done']) })).toBe(true);
    expect(isFiltered({ ...NO_FILTER, agentId: 'a1' })).toBe(true);
  });
});

describe('the list geometry (what lets a long log be windowed)', () => {
  const mk = (n: number, prefix = 'k'): UpdateLine[] =>
    Array.from({ length: n }, (_, i) => ({
      ...turnLine(row({ turnId: `${prefix}${i}` }), WHO),
      key: `${prefix}${i}`,
    }));
  const group = (id: string, lines: UpdateLine[]) => ({
    id,
    name: id,
    kind: 'room' as const,
    lines,
  });

  it('stacks a header and its lines, taller when a line is opened', () => {
    const layout = layoutBoard([group('g1', mk(2)), group('g2', mk(1, 'z'))], new Set(['k1']));
    expect(layout.items.map((i) => [i.key, i.y, i.h])).toEqual([
      ['group:g1', 0, HEADER_H],
      ['k0', HEADER_H, LINE_H],
      ['k1', HEADER_H + LINE_H, LINE_H + EXPAND_H],
      ['group:g2', HEADER_H + 2 * LINE_H + EXPAND_H, HEADER_H],
      ['z0', 2 * HEADER_H + 2 * LINE_H + EXPAND_H, LINE_H],
    ]);
    expect(layout.height).toBe(2 * HEADER_H + 3 * LINE_H + EXPAND_H);
  });

  it('returns only the items near the window, in order', () => {
    const layout = layoutBoard([group('g', mk(300))], new Set());
    const seen = visibleItems(layout, 3000, 400, 100);
    expect(seen.length).toBeLessThan(25);
    expect(seen.length).toBeGreaterThan(8);
    const first = seen[0]!;
    const last = seen.at(-1)!;
    expect(first.y + first.h).toBeGreaterThan(2900);
    expect(last.y).toBeLessThan(3500);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!.y).toBeGreaterThanOrEqual(seen[i - 1]!.y);
    expect(visibleItems(layout, 0, 0, 0)).toEqual([]);
    expect(visibleItems(layoutBoard([], new Set()), 0, 500)).toEqual([]);
  });

  it('keeps what is on screen where it is when lines arrive above it', () => {
    const before = layoutBoard([group('g', mk(50))], new Set());
    const arrived = [...mk(3, 'new'), ...mk(50)];
    const after = layoutBoard([group('g', arrived)], new Set());
    const top = 700;
    const next = keepPosition(before, after, top);
    expect(next).toBe(top + 3 * LINE_H);
    // the same line is under the same pixel
    const was = before.items.find((i) => i.y + i.h > top)!;
    const now = after.items.find((i) => i.key === was.key)!;
    expect(now.y - next).toBe(was.y - top);
  });

  it('stays at the top when it is at the top (the owner came for the new lines)', () => {
    const before = layoutBoard([group('g', mk(50))], new Set());
    const after = layoutBoard([group('g', [...mk(3, 'new'), ...mk(50)])], new Set());
    expect(keepPosition(before, after, 0)).toBe(0);
    expect(keepPosition(before, after, 5)).toBe(0);
  });

  it('does not follow a line that moved: a turn that ended jumps to the top, the reader stays where they were', () => {
    const lines = mk(40);
    const running = lines.map((l, i) =>
      i === 10 ? { ...l, kind: 'started' as const, running: true } : l,
    );
    const before = layoutBoard([group('g', running)], new Set());
    // line 10 finished: it is now the newest, first in the group
    const ended = [
      { ...lines[10]!, kind: 'done' as const, at: 999_999 },
      ...lines.filter((_, i) => i !== 10),
    ];
    const after = layoutBoard([group('g', ended)], new Set());
    const top = HEADER_H + 10 * LINE_H + 5; // line 10 is the first on screen
    const next = keepPosition(before, after, top);
    // the anchor is line 11, which now sits at the same index (one above it left, one came in at
    // the top)
    const was = before.items.find((i) => i.key === 'k11')!;
    const now = after.items.find((i) => i.key === 'k11')!;
    expect(now.y - next).toBe(was.y - top);
    expect(next).toBeGreaterThan(HEADER_H);
  });

  it('copes when the line it was looking at is gone', () => {
    const before = layoutBoard([group('g', mk(50))], new Set());
    const after = layoutBoard([group('g', mk(5))], new Set());
    const next = keepPosition(before, after, 900);
    expect(next).toBeLessThanOrEqual(after.height);
    expect(next).toBeGreaterThanOrEqual(0);
  });

  it('lists the line items only', () => {
    const layout = layoutBoard([group('g', mk(3))], new Set());
    expect(lineItems(layout).map((i) => i.key)).toEqual(['k0', 'k1', 'k2']);
  });
});

describe('recentForAgent', () => {
  it('the last three lines of one agent, newest first', () => {
    const turns = [1, 2, 3, 4].map((n) =>
      row({ turnId: `t${n}`, startedAt: n * 1000, endedAt: n * 1000 + 100, durationMs: 100 }),
    );
    turns.push(row({ agentId: 'other', turnId: 'o1', startedAt: 9000, endedAt: 9100 }));
    const lines = recentForAgent(turns, WHO, 'a1', 3);
    expect(lines.map((l) => l.key)).toEqual(['turn:a1:t4', 'turn:a1:t3', 'turn:a1:t2']);
  });
});
