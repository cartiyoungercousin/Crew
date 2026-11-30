import { describe, expect, it } from 'vitest';
import type { AgentConfig, AgentState, PendingApproval } from './agent';
import { createAgentState } from './agentReducer';
import {
  activityOf,
  activityWithReason,
  approvalsAnsweredToday,
  bucketOf,
  buildDashboard,
  dashStatusOf,
  filterGroups,
  filterNeeds,
  formatSpan,
  previewOf,
  recentEvents,
  relativePath,
  resolveTiming,
  sortRows,
  startOfDay,
  turnsStartedToday,
  type DashInputs,
  type ObservedClock,
} from './dashboard';
import type { Room } from './rooms';
import type { ReviewItem } from './review';
import { TIMELINE_CAPACITY, type TimelineEntry } from './timeline';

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
  tool: 'Bash',
  kind: 'command',
  target: 'npm test',
  workspace: 'C:/work/app',
  alwaysAllowKey: 'Bash',
  ts,
  ...extra,
});

const room = (id: string, name: string, sort: number, folder = `C:/work/${id}`): Room => ({
  id,
  name,
  folder,
  createdAt: 1,
  git: true,
  template: 'blank',
  sort,
});

const entry = (
  agentId: string,
  ts: number,
  kind: TimelineEntry['kind'],
  text: string,
  seq = ts,
): TimelineEntry => ({ id: `${ts}-${seq}`, ts, agentId, kind, tone: 'neutral', text });

const review = (id: string, agentId: string, extra: Partial<ReviewItem> = {}): ReviewItem => ({
  id,
  agentId,
  turnId: `turn-${id}`,
  title: 'Fix the login redirect',
  files: ['src/auth.ts', 'src/login.ts'],
  status: 'pending',
  createdAt: 100,
  resolvedAt: null,
  commitSha: null,
  mergedSha: null,
  note: null,
  ...extra,
});

const inputs = (over: Partial<DashInputs>): DashInputs => ({
  agents: [],
  rooms: [],
  timeline: [],
  reviews: [],
  observed: new Map(),
  dayStart: 0,
  ...over,
});

describe('status mapping', () => {
  it('maps the eleven visual states onto seven words', () => {
    const status = (visual: AgentState['visual']) => dashStatusOf({ visual, pendingApprovals: [] });
    expect(status('idle')).toBe('idle');
    expect(status('thinking')).toBe('thinking');
    for (const v of ['reading', 'editing', 'running', 'web', 'subagent'] as const)
      expect(status(v), v).toBe('working');
    expect(status('needs_approval')).toBe('waiting');
    expect(status('error')).toBe('error');
    expect(status('blocked')).toBe('blocked');
    expect(status('done')).toBe('done');
  });

  it('a waiting request wins over whatever the visual state says', () => {
    expect(dashStatusOf({ visual: 'editing', pendingApprovals: [approval('r', 1)] })).toBe(
      'waiting',
    );
  });

  it('puts needs-you, busy and resting in three buckets', () => {
    expect(bucketOf('waiting')).toBe(0);
    expect(bucketOf('error')).toBe(0);
    expect(bucketOf('working')).toBe(1);
    expect(bucketOf('thinking')).toBe(1);
    expect(bucketOf('idle')).toBe(2);
    expect(bucketOf('done')).toBe(2);
    expect(bucketOf('blocked')).toBe(2);
  });
});

describe('activity in plain words', () => {
  const a = (visual: AgentState['visual'], label: string, patch: Partial<AgentState> = {}) =>
    agent('a', 'A', { visual, label, ...patch });

  it('says what a pending request asks, and how many wait', () => {
    expect(
      activityOf(a('needs_approval', 'Run npm test?', { pendingApprovals: [approval('r', 1)] })),
    ).toBe('Asking to run npm test');
    const two = [
      approval('r2', 5, { kind: 'edit', tool: 'Edit', target: 'C:/work/app/src/a.ts' }),
      approval('r1', 1),
    ];
    expect(activityOf(a('needs_approval', '', { pendingApprovals: two }))).toBe(
      'Asking to run npm test (+1 more)',
    );
  });

  it('edits: the path relative to the folder when the file is known, else the name over the head', () => {
    expect(
      activityOf(
        a('editing', 'Editing auth.ts', { filesWritten: ['C:\\work\\app\\src\\auth.ts'] }),
      ),
    ).toBe('Editing src/auth.ts');
    expect(activityOf(a('editing', 'Editing auth.ts'))).toBe('Editing auth.ts');
    expect(activityOf(a('editing', 'Editing files'))).toBe('Editing files');
  });

  it('reads: a count once it has read two or more, else the file', () => {
    expect(
      activityOf(a('reading', 'Reading c.ts', { filesRead: ['x/a.ts', 'x/b.ts', 'x/c.ts'] })),
    ).toBe('Reading 3 files');
    expect(
      activityOf(a('reading', 'Reading README.md', { filesRead: ['C:/work/app/README.md'] })),
    ).toBe('Reading README.md');
    expect(activityOf(a('reading', 'Reading files'))).toBe('Reading files');
  });

  it('runs: "Running tests" for a test command, the command otherwise', () => {
    expect(activityOf(a('running', 'Running `npm test`'))).toBe('Running tests');
    expect(activityOf(a('running', 'Running `npx vitest run`'))).toBe('Running tests');
    expect(activityOf(a('running', 'Running `npm run build`'))).toBe('Running npm run build');
    expect(activityOf(a('running', 'Running a command'))).toBe('Running a command');
  });

  it('browsing, helpers, thinking, compacting and a reply', () => {
    expect(activityOf(a('web', 'Fetching vrm.dev'))).toBe('Fetching vrm.dev');
    expect(activityOf(a('web', 'Searching the web'))).toBe('Searching the web');
    expect(
      activityOf(
        a('subagent', 'Delegating: Research', {
          subagents: [
            { id: 's', description: 'Research VRM licensing', visual: 'thinking', label: '' },
          ],
        }),
      ),
    ).toBe('A helper is working: Research VRM licensing');
    expect(activityOf(a('thinking', 'Thinking…'))).toBe('Thinking');
    expect(activityOf(a('thinking', 'Thinking…', { compacting: true }))).toBe(
      'Compacting the conversation',
    );
    expect(activityOf(a('thinking', 'Writing reply…'))).toBe('Writing a reply');
    expect(activityOf(a('thinking', 'Planning the work'))).toBe('Planning the work');
    // a note the agent printed is shown as it came
    expect(activityOf(a('thinking', 'Checking the lockfile'))).toBe('Checking the lockfile');
  });

  it('errors, blocks, done and rest', () => {
    expect(activityOf(a('error', 'Error'))).toBe('Stopped with an error');
    expect(activityOf(a('error', 'Command failed: `npm test`'))).toBe('Command failed: npm test');
    expect(activityOf(a('blocked', 'Blocked'))).toBe('Stopped after a request was denied');
    expect(activityOf(a('blocked', 'Blocked: touches .env'))).toBe('Blocked: touches .env');
    expect(activityOf(a('done', 'Done'))).toBe('Finished the turn');
    expect(activityOf(a('idle', 'Idle'))).toBe('Waiting for a message');
    expect(activityOf(a('idle', 'Stopped'))).toBe('Stopped by you');
  });
});

describe('message preview', () => {
  it('is the latest assistant message, flattened, with markdown marks and code dropped', () => {
    const messages = [
      { role: 'user', text: 'do it' },
      { role: 'assistant', text: 'First reply' },
      {
        role: 'assistant',
        text: '## Done\n\nI **fixed** the `redirect`.\n```ts\nconst x = 1\n```\nSee [the PR](https://x.y).',
      },
      { role: 'user', text: 'thanks' },
    ];
    expect(previewOf(messages)).toBe('Done I fixed the redirect. See the PR.');
  });

  it('is empty when the agent has said nothing yet, and cut at the limit', () => {
    expect(previewOf([{ role: 'user', text: 'hi' }])).toBe('');
    expect(previewOf([{ role: 'assistant', text: 'x'.repeat(500) }], 50)).toHaveLength(50);
    expect(previewOf([{ role: 'assistant', text: '   ' }])).toBe('');
  });
});

describe('paths, spans and the day', () => {
  it('drops the workspace prefix with either slash, case-insensitively', () => {
    expect(relativePath('C:\\Work\\App\\src\\a.ts', 'c:/work/app')).toBe('src/a.ts');
    expect(relativePath('/other/place/a.ts', 'C:/work/app')).toBe('/other/place/a.ts');
  });

  it('formats a span at a glance', () => {
    expect(formatSpan(-5)).toBe('0s');
    expect(formatSpan(12_000)).toBe('12s');
    expect(formatSpan(245_000)).toBe('4:05');
    expect(formatSpan(42 * 60_000)).toBe('42m');
    expect(formatSpan((3 * 60 + 5) * 60_000)).toBe('3h 05m');
    expect(formatSpan(50 * 3_600_000)).toBe('2d');
  });

  it('startOfDay is local midnight', () => {
    const noon = new Date(2026, 10, 18, 12, 30, 0).getTime();
    expect(startOfDay(noon)).toBe(new Date(2026, 10, 18, 0, 0, 0, 0).getTime());
  });
});

describe('timing', () => {
  const busy = agent('a', 'A', { busy: true, visual: 'editing' });
  const idle = agent('a', 'A', { busy: false, visual: 'idle' });
  const tl = [
    entry('a', 900, 'turn', 'Finished the turn'),
    entry('a', 500, 'turn', 'Started: fix the login'),
    entry('a', 400, 'turn', 'Finished the turn'),
  ];

  it('a waiting request knows its own start exactly', () => {
    const waiting = agent('a', 'A', {
      busy: true,
      pendingApprovals: [approval('r2', 700), approval('r1', 650)],
    });
    expect(resolveTiming(waiting, undefined, tl).stateSince).toBe(650);
  });

  it('uses what the window saw live while it still holds, else the timeline', () => {
    const seen: ObservedClock = {
      visual: 'editing',
      since: 777,
      turnStartedAt: 600,
      turnEndedAt: null,
    };
    expect(resolveTiming(busy, seen, tl)).toEqual({
      stateSince: 777,
      turnStartedAt: 600,
      turnEndedAt: null,
    });
    // the state changed since (the observed clock is for another visual): fall back to the turn
    const stale: ObservedClock = {
      visual: 'thinking',
      since: 777,
      turnStartedAt: null,
      turnEndedAt: null,
    };
    expect(resolveTiming(busy, stale, tl).stateSince).toBe(500);
  });

  it('from the timeline alone: a busy agent is in its turn since the start, a resting one since the last end', () => {
    const noTurn = [
      entry('a', 900, 'turn', 'Finished the turn'),
      entry('a', 500, 'turn', 'Started: x'),
    ];
    // newest first: the end (900) is after the start (500)
    expect(resolveTiming(idle, undefined, noTurn)).toEqual({
      stateSince: 900,
      turnStartedAt: 500,
      turnEndedAt: 900,
    });
    const running = [
      entry('a', 500, 'turn', 'Started: x'),
      entry('a', 400, 'turn', 'Finished the turn'),
    ];
    // the only end is older than the start: it belongs to the turn before, so this turn has not
    // ended
    expect(resolveTiming(busy, undefined, running)).toEqual({
      stateSince: 500,
      turnStartedAt: 500,
      turnEndedAt: null,
    });
  });

  it('is all unknown with no history', () => {
    expect(resolveTiming(idle, undefined, [])).toEqual({
      stateSince: null,
      turnStartedAt: null,
      turnEndedAt: null,
    });
  });
});

describe('today counts from the timeline', () => {
  const day = 1000;
  const timeline = [
    entry('a', 3000, 'approval', 'You allowed: Run npm test', 1),
    entry('a', 2900, 'turn', 'Started: two', 2),
    entry('b', 2800, 'approval', 'You denied: Run git push', 3),
    entry('a', 2700, 'approval', 'Asked: Run npm test', 4),
    entry('a', 2000, 'turn', 'Started: one', 5),
    entry('a', 500, 'turn', 'Started: yesterday', 6),
    entry('a', 400, 'approval', 'You always allowed: Edit a.ts', 7),
  ];

  it('counts turns an agent started today, not the others or yesterday', () => {
    expect(turnsStartedToday(timeline, 'a', day)).toEqual({ count: 2, atLeast: false });
    expect(turnsStartedToday(timeline, 'b', day)).toEqual({ count: 0, atLeast: false });
  });

  it('counts answered approvals, not the asking line', () => {
    expect(approvalsAnsweredToday(timeline, day)).toEqual({ count: 2, atLeast: false });
  });

  it('says "at least" when the log is full and its oldest line is still today', () => {
    const full = Array.from({ length: TIMELINE_CAPACITY }, (_, i) =>
      entry('a', 10_000 - i, 'turn', 'Started: x', i),
    );
    expect(turnsStartedToday(full, 'a', 1).atLeast).toBe(true);
    expect(turnsStartedToday(full, 'a', 20_000).atLeast).toBe(false);
  });

  it('recentEvents is the last ten lines of one agent, newest first', () => {
    const many = Array.from({ length: 15 }, (_, i) =>
      entry(i % 2 === 0 ? 'a' : 'b', 100 - i, 'file', `n${i}`, i),
    );
    const got = recentEvents(many, 'a');
    expect(got).toHaveLength(8);
    expect(got.map((e) => e.text)).toEqual(['n0', 'n2', 'n4', 'n6', 'n8', 'n10', 'n12', 'n14']);
    expect(recentEvents(many, 'a', 3)).toHaveLength(3);
  });
});

describe('buildDashboard', () => {
  const rooms = [room('r2', 'Backend', 2), room('r1', 'Site', 1)];
  const scout = agent('scout', 'Scout', { visual: 'idle' }, { roomId: 'r1' });
  const mika = agent(
    'mika',
    'Mika',
    { visual: 'editing', busy: true, label: 'Editing a.ts' },
    { roomId: 'r1' },
  );
  const bo = agent(
    'bo',
    'Bo',
    { visual: 'needs_approval', pendingApprovals: [approval('rq', 50)], busy: true },
    { roomId: 'r1' },
  );
  const dee = agent('dee', 'Dee', { visual: 'thinking', busy: true }, { roomId: 'r2' });

  it('groups by room in the lobby order and drops rooms with nobody in them', () => {
    const empty = room('r3', 'Empty', 3);
    const d = buildDashboard(inputs({ agents: [scout, dee], rooms: [...rooms, empty] }));
    expect(d.groups.map((g) => g.name)).toEqual(['Site', 'Backend']);
    expect(d.groups[0]!.rows.map((r) => r.agentId)).toEqual(['scout']);
    expect(d.groups[0]!.folder).toBe('C:/work/r1');
  });

  it('sorts needs-you, then busy, then resting; inside a bucket the agents keep their own order', () => {
    const d = buildDashboard(inputs({ agents: [scout, mika, bo], rooms }));
    expect(d.groups[0]!.rows.map((r) => r.agentId)).toEqual(['bo', 'mika', 'scout']);
    expect(d.groups[0]!.counts).toEqual({
      agents: 3,
      helpers: 0,
      working: 1,
      needsYou: 1,
      resting: 1,
    });
  });

  it('keeps the order stable: the same agents in another state order give the same rows when buckets tie', () => {
    const a1 = agent('a1', 'A1', { visual: 'editing', busy: true }, { roomId: 'r1' });
    const a2 = agent('a2', 'A2', { visual: 'running', busy: true }, { roomId: 'r1' });
    const a3 = agent('a3', 'A3', { visual: 'thinking', busy: true }, { roomId: 'r1' });
    const before = buildDashboard(inputs({ agents: [a1, a2, a3], rooms })).groups[0]!.rows.map(
      (r) => r.agentId,
    );
    // a2 and a3 swap what they are doing; nobody changes bucket, so nobody moves
    const swapped = buildDashboard(
      inputs({ agents: [a1, { ...a2, visual: 'thinking' }, { ...a3, visual: 'running' }], rooms }),
    ).groups[0]!.rows.map((r) => r.agentId);
    expect(before).toEqual(['a1', 'a2', 'a3']);
    expect(swapped).toEqual(before);
  });

  it('sortRows is a pure, stable sort that does not touch its input', () => {
    const d = buildDashboard(inputs({ agents: [scout, mika, bo], rooms }));
    const rows = [...d.groups[0]!.rows].reverse();
    const copy = [...rows];
    expect(sortRows(rows).map((r) => r.agentId)).toEqual(['bo', 'mika', 'scout']);
    expect(rows).toEqual(copy);
  });

  it('puts terminal sessions in the room that claims their folder, the others in one "Terminal sessions" group', () => {
    const inRoom = agent(
      'ext1',
      'Session A',
      { visual: 'thinking', busy: true },
      { adapter: 'external', roomId: null, external: { sessionId: 's1', cwd: 'C:/work/r2/sub' } },
    );
    const loose = agent(
      'ext2',
      'Session B',
      { visual: 'idle' },
      {
        adapter: 'external',
        roomId: null,
        external: { sessionId: 's2', cwd: 'C:/elsewhere/tool' },
      },
    );
    const d = buildDashboard(inputs({ agents: [dee, inRoom, loose], rooms }));
    expect(d.groups.map((g) => g.name)).toEqual(['Backend', 'Terminal sessions']);
    expect(d.groups[0]!.rows.map((r) => r.agentId)).toEqual(['dee', 'ext1']);
    expect(d.groups[1]!.kind).toBe('sessions');
    const session = d.groups[1]!.rows[0]!;
    expect(session.terminal).toBe(true);
    expect(session.canStop).toBe(false);
    expect(session.roomName).toBe('tool');
  });

  it('puts every pending approval, then errors, then reviews waiting in "Needs you"', () => {
    const second = agent(
      'ann',
      'Ann',
      {
        visual: 'needs_approval',
        pendingApprovals: [
          approval('rA', 20, {
            tool: 'Edit',
            kind: 'edit',
            target: 'C:/work/app/src/a.ts',
            dangerReason: 'Outside the folder',
          }),
          approval('rB', 90),
        ],
      },
      { roomId: 'r2' },
    );
    const broken = agent('err', 'Err', { visual: 'error', label: 'Error' }, { roomId: 'r2' });
    const d = buildDashboard(
      inputs({
        agents: [bo, second, broken],
        rooms,
        reviews: [
          review('v1', 'bo', { createdAt: 5 }),
          review('v2', 'bo', { status: 'accepted' }),
          review('v3', 'ghost'),
        ],
      }),
    );
    expect(d.needs.map((n) => n.id)).toEqual([
      'approval:rA',
      'approval:rq',
      'approval:rB',
      'error:err',
      'review:v1',
    ]);
    const first = d.needs[0]!;
    expect(first).toMatchObject({
      kind: 'approval',
      name: 'Ann',
      roomName: 'Backend',
      tool: 'Edit',
      summary: 'Edit a.ts',
      danger: 'Outside the folder',
    });
    expect(d.needs[3]).toMatchObject({ kind: 'error', summary: 'Stopped with an error' });
    expect(d.needs[4]).toMatchObject({
      kind: 'review',
      summary: '2 files changed: Fix the login redirect',
      reviewId: 'v1',
    });
    expect(d.summary).toMatchObject({ agents: 3, waiting: 2, errors: 1, reviewsWaiting: 1 });
  });

  it('counts the summary strip from the rows', () => {
    const d = buildDashboard(inputs({ agents: [scout, mika, bo, dee], rooms }));
    expect(d.summary).toEqual({
      agents: 4,
      working: 2,
      waiting: 1,
      errors: 0,
      resting: 1,
      reviewsWaiting: 0,
    });
  });

  it('a row carries the plain facts: task, steps, files, branch, usage, preview, timing', () => {
    const rich = agent(
      'rich',
      'Rich',
      {
        visual: 'editing',
        busy: true,
        label: 'Editing auth.ts',
        taskTitle: 'Fix the login redirect',
        todos: [
          { content: 'a', status: 'completed' },
          { content: 'b', status: 'in_progress' },
        ],
        filesWritten: [
          'C:/work/app/src/auth.ts',
          'C:/work/app/src/auth.ts',
          'C:/work/app/src/b.ts',
        ],
        filesRead: ['C:/work/app/README.md'],
        lastTurnUsage: { input: 1000, cacheRead: 8000, cacheWrite: 500, output: 400 },
        context: { used: 62_000, window: 200_000 },
        model: 'claude-sonnet-5-5',
        messages: [{ id: 'm', role: 'assistant', text: 'Working on it.', ts: 1 }],
      },
      { roomId: 'r1', worktreeOf: 'C:/work/r1', baseBranch: 'main', workspacePath: 'C:/work/app' },
    );
    const tl = [entry('rich', 4000, 'turn', 'Started: fix', 1)];
    const d = buildDashboard(inputs({ agents: [rich], rooms, timeline: tl, dayStart: 1000 }));
    const row = d.groups[0]!.rows[0]!;
    expect(row).toMatchObject({
      activity: 'Editing src/auth.ts',
      task: 'Fix the login redirect',
      steps: { done: 1, total: 2, percent: 50 },
      filesChanged: ['src/auth.ts', 'src/b.ts'],
      filesRead: ['README.md'],
      usage: '9.9k tokens · 1.5k new',
      context: { percent: 31, label: '31% of 200k', level: 'ok' },
      model: 'claude-sonnet-5-5',
      isolated: { baseBranch: 'main', folder: 'C:/work/app' },
      preview: 'Working on it.',
      status: 'working',
      statusText: 'Working',
      canStop: true,
      turnsToday: { count: 1, atLeast: false },
    });
    expect(row.timing.turnStartedAt).toBe(4000);
  });

  it('no agents, no groups', () => {
    const d = buildDashboard(inputs({ rooms }));
    expect(d).toEqual({
      needs: [],
      groups: [],
      summary: { agents: 0, working: 0, waiting: 0, errors: 0, resting: 0, reviewsWaiting: 0 },
    });
  });

  it('a room filter keeps the room and the needs-you items of its agents only', () => {
    const d = buildDashboard(inputs({ agents: [bo, dee], rooms }));
    const only = filterGroups(d.groups, 'r2');
    expect(only.map((g) => g.id)).toEqual(['r2']);
    expect(filterGroups(d.groups, null)).toHaveLength(2);
    expect(filterNeeds(d.needs, only)).toEqual([]);
    expect(filterNeeds(d.needs, filterGroups(d.groups, 'r1')).map((n) => n.agentId)).toEqual([
      'bo',
    ]);
  });
});

describe('the reason behind an error or a block', () => {
  const a = (visual: AgentState['visual'], label: string) => agent('a', 'A', { visual, label });

  it('uses the timeline line when the head label only says "Error"', () => {
    const tl = [
      entry('a', 300, 'file', 'Changed a.ts'),
      entry('a', 200, 'error', 'Error: 2 tests failed'),
      entry('a', 100, 'error', 'Error: older'),
    ];
    expect(activityWithReason(a('error', 'Error'), tl)).toBe('Error: 2 tests failed');
    expect(activityWithReason(a('error', 'Error'), [])).toBe('Stopped with an error');
    // a label that already says why is kept
    expect(activityWithReason(a('error', 'Command failed: `npm test`'), tl)).toBe(
      'Command failed: npm test',
    );
  });

  it('a usage limit line counts as the reason for an error; a guard line for a block', () => {
    expect(
      activityWithReason(a('error', 'Error'), [entry('a', 1, 'limit', 'Usage limit reached')]),
    ).toBe('Usage limit reached');
    expect(
      activityWithReason(a('blocked', 'Blocked'), [
        entry('a', 1, 'guard', 'The guard stepped in: touches .env'),
      ]),
    ).toBe('The guard stepped in: touches .env');
  });

  it('leaves every other state alone', () => {
    expect(
      activityWithReason(a('editing', 'Editing a.ts'), [entry('a', 1, 'error', 'Error: x')]),
    ).toBe('Editing a.ts');
  });
});

describe('off track in "Needs you"', () => {
  const rooms = [room('r1', 'Site', 1)];
  const bo = agent('bo', 'Bo', { visual: 'needs_approval', pendingApprovals: [approval('rq', 50)], busy: true }, { roomId: 'r1' });
  const mika = agent('mika', 'Mika', { visual: 'running', busy: true, label: 'Running `npm test`' }, { roomId: 'r1' });
  const alert = {
    id: 'mika|failing:cmd|npm test',
    agentId: 'mika',
    kind: 'failing' as const,
    reason: '`npm test` failed 4 times in a row',
    since: 900,
  };

  it('joins the lane after approvals and errors, with its reason and the alert it names', () => {
    const d = buildDashboard(inputs({ agents: [mika, bo], rooms, offTrack: [alert] }));
    expect(d.needs.map((n) => n.kind)).toEqual(['approval', 'offtrack']);
    const off = d.needs[1]!;
    expect(off).toMatchObject({
      id: `offtrack:${alert.id}`,
      agentId: 'mika',
      name: 'Mika',
      summary: '`npm test` failed 4 times in a row',
      since: 900,
      offTrack: { id: alert.id, alertKind: 'failing' },
      canStop: true,
    });
  });

  it('is quieter than an approval: it does not make the agent "waiting" or count as one', () => {
    const d = buildDashboard(inputs({ agents: [mika], rooms, offTrack: [alert] }));
    expect(d.summary.waiting).toBe(0);
    expect(d.groups[0]!.rows[0]!.status).toBe('working');
    expect(d.groups[0]!.rows[0]!.offTrack).toEqual({ id: alert.id, reason: alert.reason });
  });

  it('a terminal session cannot be stopped from here', () => {
    const ext = agent('ext', 'Session', { visual: 'running', busy: true }, { adapter: 'external', roomId: 'r1' });
    const d = buildDashboard(
      inputs({ agents: [ext], rooms, offTrack: [{ ...alert, id: 'ext|x', agentId: 'ext' }] }),
    );
    expect(d.needs[0]).toMatchObject({ kind: 'offtrack', terminal: true, canStop: false });
  });

  it('a helper alert is listed under the lead, and does not tag the lead row', () => {
    const d = buildDashboard(
      inputs({ agents: [mika], rooms, offTrack: [{ ...alert, id: 'mika::h1|x', helperId: 'h1' }] }),
    );
    expect(d.needs[0]?.offTrack?.helperId).toBe('h1');
    expect(d.groups[0]!.rows[0]!.offTrack).toBeUndefined();
  });

  it('ignores an alert for an agent that is not there, and none at all by default', () => {
    expect(buildDashboard(inputs({ agents: [mika], rooms, offTrack: [{ ...alert, agentId: 'gone' }] })).needs).toEqual([]);
    expect(buildDashboard(inputs({ agents: [mika], rooms })).needs).toEqual([]);
  });
});
