import { describe, expect, it } from 'vitest';
import type { AgentConfig, AgentState, PendingApproval } from './agent';
import { createAgentState } from './agentReducer';
import { buildDashboard, type DashRow } from './dashboard';
import { makeItem } from './queue/model';
import {
  DEFAULT_OPTIONS,
  DEFAULT_QUEUE_CONFIG,
  EMPTY_SNAPSHOT,
  type QueueItemView,
  type QueueSnapshot,
} from './queue/types';
import type { OffTrackAlert } from './offTrack';
import type { ReviewItem } from './review';
import type { Room } from './rooms';
import type { RunExtras, TurnSummary } from './runRecord';
import type { WorkflowRunView } from './workflow';
import {
  BOARD_COLUMNS,
  COLUMN_CARD_CAP,
  NO_BOARD_FILTER,
  boardHeadline,
  buildBoard,
  cardLabel,
  engineLabelOfTurn,
  isBoardFiltered,
  moveTargets,
  normalizeFilter,
  outcomeWords,
  resolveQueueDrop,
  type BoardInputs,
} from './roomBoard';

const DAY = new Date(2026, 10, 24, 0, 0, 0).getTime();
const NOW = DAY + 14 * 3_600_000;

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
const room = (id: string, name: string, sort: number): Room => ({
  id,
  name,
  folder: `C:/work/${id}`,
  createdAt: 1,
  git: true,
  template: 'blank',
  sort,
});
const approval = (requestId: string, ts: number): PendingApproval => ({
  requestId,
  toolUseId: `t-${requestId}`,
  tool: 'Bash',
  kind: 'command',
  target: 'npm test',
  workspace: 'C:/work/app',
  alwaysAllowKey: 'Bash',
  ts,
});

const turn = (
  over: Partial<TurnSummary> & Pick<TurnSummary, 'agentId' | 'turnId'>,
): TurnSummary => ({
  agentName: 'A',
  roomId: 'atlas',
  terminal: false,
  title: 'Fix the login redirect',
  startedAt: NOW - 600_000,
  endedAt: NOW - 300_000,
  outcome: 'done',
  durationMs: 300_000,
  toolCount: 4,
  failedCount: 0,
  helperCount: 0,
  fileCount: 2,
  files: ['src/auth.ts', 'src/login.ts'],
  ...over,
});
const withExtra = (t: TurnSummary, extra: RunExtras): TurnSummary => ({ ...t, extra });

const review = (
  id: string,
  agentId: string,
  turnId: string,
  over: Partial<ReviewItem> = {},
): ReviewItem => ({
  id,
  agentId,
  turnId,
  title: 'Add dark mode',
  files: ['a.ts', 'b.ts', 'c.ts'],
  status: 'pending',
  createdAt: NOW - 100_000,
  resolvedAt: null,
  commitSha: null,
  mergedSha: null,
  note: null,
  ...over,
});

function queueOf(agentId: string, texts: string[]): QueueSnapshot {
  const items: QueueItemView[] = texts.map((text, i) => ({
    ...makeItem({
      id: `${agentId}-q${i}`,
      agentId,
      text,
      now: NOW - 1000 * (texts.length - i),
      order: i,
      options: DEFAULT_OPTIONS,
    }),
    reason: 'Waiting for the agent to finish',
    armed: true,
    startsAt: null,
    expiresAt: null,
    afterName: null,
  }));
  return {
    ...EMPTY_SNAPSHOT,
    agents: [
      {
        agentId,
        config: DEFAULT_QUEUE_CONFIG,
        items,
        live: items.length,
        needsResume: 0,
        heldByClaude: false,
      },
    ],
  };
}

interface World {
  agents: AgentState[];
  turns?: TurnSummary[];
  reviews?: ReviewItem[];
  queue?: QueueSnapshot;
  workflowRuns?: WorkflowRunView[];
}

function board(world: World & { offTrack?: OffTrackAlert[] }, filter = NO_BOARD_FILTER) {
  const dash = buildDashboard({
    offTrack: world.offTrack ?? [],
    agents: world.agents,
    rooms: [room('atlas', 'Atlas site', 0), room('ledger', 'Ledger API', 1)],
    timeline: [],
    reviews: world.reviews ?? [],
    observed: new Map(),
    dayStart: DAY,
  });
  const rows: DashRow[] = dash.groups.flatMap((g) => g.rows);
  const inputs: BoardInputs = {
    rows,
    needs: dash.needs,
    queue: world.queue ?? EMPTY_SNAPSHOT,
    turns: world.turns ?? [],
    reviews: world.reviews ?? [],
    workflowRuns: world.workflowRuns ?? [],
    dayStart: DAY,
  };
  return { board: buildBoard(inputs, filter), rows, inputs };
}

const inAtlas = { workspacePath: 'C:/work/atlas', roomId: 'atlas' };
const inLedger = { workspacePath: 'C:/work/ledger', roomId: 'ledger' };
const cardsOf = (b: ReturnType<typeof buildBoard>, id: string) =>
  b.columns.find((c) => c.id === id)!.cards;

describe('an off-track agent in the Needs you column', () => {
  const alert: OffTrackAlert = {
    id: 'mika|failing:cmd|npm test',
    agentId: 'mika',
    kind: 'failing',
    reason: '`npm test` failed 4 times in a row',
    since: NOW - 60_000,
  };
  const mika = agent(
    'mika',
    'Mika',
    { visual: 'running', busy: true, label: 'Running `npm test`' },
    inAtlas,
  );
  const bo = agent(
    'bo',
    'Bo',
    { visual: 'needs_approval', busy: true, pendingApprovals: [approval('rq', NOW - 1000)] },
    inAtlas,
  );

  it('is a card of its own kind in the column, after the approvals', () => {
    const { board: b } = board({ agents: [mika, bo], offTrack: [alert] });
    const needs = cardsOf(b, 'needs');
    expect(needs.map((c) => c.kind)).toEqual(['approval', 'offtrack']);
    expect(needs[1]).toMatchObject({
      title: '`npm test` failed 4 times in a row',
      need: { kind: 'offtrack', offTrack: { id: alert.id } },
      who: { name: 'Mika' },
    });
    expect(b.counts.needs).toBe(2);
  });

  it('is not an extra card in Working, and does not appear for another room under a filter', () => {
    const { board: b } = board({ agents: [mika], offTrack: [alert] });
    expect(cardsOf(b, 'needs')).toHaveLength(1);
    const other = board(
      { agents: [mika], offTrack: [alert] },
      { ...NO_BOARD_FILTER, roomId: 'ledger' },
    );
    expect(cardsOf(other.board, 'needs')).toHaveLength(0);
  });
});

describe('the columns', () => {
  it('are the six of the brief, in order', () => {
    expect(BOARD_COLUMNS.map((c) => c.id)).toEqual([
      'queued',
      'working',
      'needs',
      'review',
      'done',
      'failed',
    ]);
    expect(board({ agents: [] }).board.columns.map((c) => c.id)).toEqual(
      BOARD_COLUMNS.map((c) => c.id),
    );
  });

  it('an empty scope is flagged', () => {
    const { board: b } = board({ agents: [] });
    expect(b.noAgents).toBe(true);
    expect(b.counts.working).toBe(0);
    expect(boardHeadline(b)).toBe('All quiet');
  });
});

describe('Working', () => {
  const busy = agent(
    'a1',
    'Scout',
    {
      busy: true,
      visual: 'editing',
      label: 'Editing auth.ts',
      taskTitle: 'Fix the login redirect',
      filesWritten: ['C:/work/atlas/src/auth.ts'],
      subagents: [
        {
          id: 'h1',
          description: 'Check the tests',
          subagentType: 'general-purpose',
          startedAt: NOW,
        } as never,
      ],
    },
    inAtlas,
  );

  it('one card for each agent that is running a turn, with the step it is on', () => {
    const { board: b } = board({ agents: [busy, agent('a2', 'Mika', {}, inAtlas)] });
    const all = cardsOf(b, 'working');
    // the agent's own card, then its helper's card right after it
    expect(all.map((c) => c.kind)).toEqual(['turn', 'helper']);
    const cards = all.filter((c) => c.kind !== 'helper');
    expect(cards).toHaveLength(1);
    expect(cards[0]!.who?.name).toBe('Scout');
    expect(cards[0]!.detail).toBe('Editing src/auth.ts');
    expect(cards[0]!.running).toBe(true);
    expect(cards[0]!.canStop).toBe(true);
    expect(cards[0]!.files).toBe(1);
    expect(cards[0]!.helperCount).toBe(1);
    expect(cards[0]!.helpers[0]!.state).toBe('running');
  });

  it("a helper's work is a card of its own, linked to its lead; it stays while the lead is idle, and lands in Done or Failed", () => {
    const idleLead = agent(
      'a1',
      'Scout',
      {
        subagents: [
          {
            id: 'bg',
            description: 'Survey part 1',
            visual: 'reading',
            label: 'Reading notes.md',
            who: { agentType: 'general-purpose', background: true, model: 'fable' },
            startedAt: NOW - 600_000,
          },
        ],
        finishedSubagents: [
          {
            id: 'ok',
            description: 'Check the tests',
            visual: 'thinking',
            label: '',
            startedAt: NOW - 300_000,
            endedAt: NOW - 60_000,
            ok: true,
          },
          {
            id: 'bad',
            description: 'Fetch a page',
            visual: 'thinking',
            label: '',
            startedAt: NOW - 200_000,
            endedAt: NOW - 30_000,
            ok: false,
          },
        ],
      },
      inAtlas,
    );
    const { board: b } = board({ agents: [idleLead] });
    const working = cardsOf(b, 'working');
    expect(working.map((c) => [c.kind, c.title, c.detail])).toEqual([
      ['helper', 'Survey part 1', 'Reading notes.md'],
    ]);
    expect(working[0]!.helper).toMatchObject({
      key: 'helper:a1::bg',
      leadName: 'Scout',
      type: 'general-purpose',
      model: 'fable',
      background: true,
    });
    expect(working[0]!.who?.agentId).toBe('a1');
    expect(cardLabel(working[0]!)).toMatch(/^Helper of Scout, working: Survey part 1/);
    expect(cardsOf(b, 'done').map((c) => c.title)).toContain('Check the tests');
    expect(cardsOf(b, 'failed').map((c) => c.title)).toContain('Fetch a page');
    expect(cardsOf(b, 'done').find((c) => c.kind === 'helper')!.durationMs).toBe(240_000);
  });

  it('takes the title, the start and the tests from the recorded running turn', () => {
    const running = withExtra(
      turn({
        agentId: 'a1',
        turnId: 't9',
        outcome: 'running',
        startedAt: NOW - 90_000,
        title: 'Refactor the parser',
      }),
      { tests: { runs: 1, failedRuns: 0, last: 'passed' } },
    );
    const { board: b } = board({ agents: [busy], turns: [running] });
    const card = cardsOf(b, 'working')[0]!;
    expect(card.title).toBe('Refactor the parser');
    expect(card.startedAt).toBe(NOW - 90_000);
    expect(card.turnId).toBe('t9');
    expect(card.tests).toBe('passed');
  });

  it('a recorded turn that says running for an agent that is not busy draws nothing', () => {
    const stale = turn({ agentId: 'a2', turnId: 'old', outcome: 'running' });
    const { board: b } = board({ agents: [agent('a2', 'Mika', {}, inAtlas)], turns: [stale] });
    expect(cardsOf(b, 'working')).toHaveLength(0);
    expect(cardsOf(b, 'done')).toHaveLength(0);
  });

  it('an agent waiting for a yes stays in Working and says so', () => {
    const waiting = agent(
      'a3',
      'Bo',
      { busy: true, visual: 'needs_approval', pendingApprovals: [approval('r1', NOW - 5000)] },
      inAtlas,
    );
    const { board: b } = board({ agents: [waiting] });
    expect(cardsOf(b, 'working')[0]!.detail).toBe('Waiting for you: 1 request');
    expect(cardsOf(b, 'needs')).toHaveLength(1);
  });

  it('keeps the agents in their own order whatever happens to their clocks', () => {
    const a = agent('a', 'A', { busy: true, visual: 'thinking', label: 'Thinking' }, inAtlas);
    const z = agent('z', 'Z', { busy: true, visual: 'thinking', label: 'Thinking' }, inAtlas);
    const first = cardsOf(board({ agents: [a, z] }).board, 'working').map((c) => c.who!.name);
    const later = cardsOf(
      board({
        agents: [a, z],
        turns: [turn({ agentId: 'z', turnId: 't', outcome: 'running', startedAt: NOW - 1 })],
      }).board,
      'working',
    ).map((c) => c.who!.name);
    expect(first).toEqual(['A', 'Z']);
    expect(later).toEqual(first);
  });
});

describe('Needs you', () => {
  it('one card for each waiting request, the oldest first', () => {
    const a = agent(
      'a',
      'A',
      { busy: true, pendingApprovals: [approval('r2', 2000), approval('r1', 1000)] },
      inAtlas,
    );
    const b2 = agent('b', 'B', { busy: true, pendingApprovals: [approval('r3', 1500)] }, inAtlas);
    const { board: b } = board({ agents: [a, b2] });
    expect(cardsOf(b, 'needs').map((c) => c.need!.approval!.requestId)).toEqual(['r1', 'r3', 'r2']);
    expect(b.summary.needsYou).toBe(2);
    expect(boardHeadline(b)).toContain('3 need you');
  });

  it('a workflow run parked at a gate is a Needs you card, not an approval', () => {
    const run = wfRun({ id: 'w1', pause: { reason: 'gate', message: 'Pick' } });
    const { board: b } = board({ agents: [agent('a', 'A', {}, inAtlas)], workflowRuns: [run] });
    const card = cardsOf(b, 'needs')[0]!;
    expect(card.kind).toBe('workflow');
    expect(card.detail).toBe('Waiting at a gate for you');
    expect(card.need).toBeUndefined();
  });
});

describe('Review', () => {
  it('a pending review is a card, and its turn is not also in Done', () => {
    const t = withExtra(turn({ agentId: 'a1', turnId: 'tr1' }), {
      usage: { input: 1000, cacheRead: 5000, cacheWrite: 500, output: 800 },
      tests: { runs: 1, failedRuns: 0, last: 'passed' },
    });
    const { board: b } = board({
      agents: [agent('a1', 'Scout', {}, inAtlas)],
      turns: [t],
      reviews: [review('rv1', 'a1', 'tr1')],
    });
    const cards = cardsOf(b, 'review');
    expect(cards).toHaveLength(1);
    expect(cards[0]!.reviewId).toBe('rv1');
    expect(cards[0]!.tokensLabel).toBe('7.3k tokens');
    expect(cards[0]!.tests).toBe('passed');
    expect(cards[0]!.files).toBe(3);
    expect(cardsOf(b, 'done')).toHaveLength(0);
  });

  it('a review whose turn ended as done with its last test run failing carries the mark', () => {
    const failing = withExtra(turn({ agentId: 'a1', turnId: 'tr1' }), {
      tests: { runs: 2, failedRuns: 2, last: 'failed', failedTests: 1 },
      reply: 'All tests pass, ready to merge.',
    });
    const fixed = withExtra(turn({ agentId: 'a1', turnId: 'tr2' }), {
      tests: { runs: 2, failedRuns: 1, last: 'passed' },
    });
    const { board: b } = board({
      agents: [agent('a1', 'Scout', {}, inAtlas)],
      turns: [failing, fixed],
      reviews: [review('rv1', 'a1', 'tr1'), review('rv2', 'a1', 'tr2')],
    });
    const byReview = new Map(cardsOf(b, 'review').map((c) => [c.reviewId, c]));
    expect(byReview.get('rv1')!.lastTestFailed).toBe(true);
    expect(cardLabel(byReview.get('rv1')!)).toMatch(/Last test run failed$/);
    expect(byReview.get('rv2')!.lastTestFailed).toBe(false);
  });

  it('a settled review is not on the board', () => {
    const { board: b } = board({
      agents: [agent('a1', 'Scout', {}, inAtlas)],
      reviews: [review('rv1', 'a1', 'tr1', { status: 'accepted' })],
    });
    expect(cardsOf(b, 'review')).toHaveLength(0);
  });
});

describe('Done and Failed', () => {
  const scout = agent('a1', 'Scout', {}, inAtlas);

  it('only today: yesterday is not on the board', () => {
    const today = turn({ agentId: 'a1', turnId: 't1' });
    const yesterday = turn({
      agentId: 'a1',
      turnId: 't0',
      startedAt: DAY - 7200_000,
      endedAt: DAY - 3600_000,
    });
    const { board: b } = board({ agents: [scout], turns: [today, yesterday] });
    expect(cardsOf(b, 'done').map((c) => c.turnId)).toEqual(['t1']);
  });

  it('newest first', () => {
    const ts = [1, 2, 3].map((n) =>
      turn({ agentId: 'a1', turnId: `t${n}`, endedAt: NOW - 100_000 * (4 - n) }),
    );
    const { board: b } = board({ agents: [scout], turns: ts });
    expect(cardsOf(b, 'done').map((c) => c.turnId)).toEqual(['t3', 't2', 't1']);
  });

  it('sorts failures, stops, denials, interruptions and failing tests into Failed', () => {
    const ts = [
      turn({ agentId: 'a1', turnId: 'e', outcome: 'error' }),
      turn({ agentId: 'a1', turnId: 's', outcome: 'stopped' }),
      turn({ agentId: 'a1', turnId: 'd', outcome: 'denied' }),
      turn({ agentId: 'a1', turnId: 'i', outcome: 'interrupted' }),
      withExtra(turn({ agentId: 'a1', turnId: 'f', outcome: 'done' }), {
        tests: { runs: 2, failedRuns: 1, last: 'failed', failedTests: 2 },
      }),
      turn({ agentId: 'a1', turnId: 'ok' }),
    ];
    const { board: b } = board({ agents: [scout], turns: ts });
    expect(
      cardsOf(b, 'failed')
        .map((c) => c.turnId)
        .sort(),
    ).toEqual(['d', 'e', 'f', 'i', 's']);
    expect(cardsOf(b, 'done').map((c) => c.turnId)).toEqual(['ok']);
    expect(cardsOf(b, 'failed').find((c) => c.turnId === 'f')!.detail).toBe('Tests failed (2)');
    // only the turn that ended as done with failing tests carries the mark; an error is a plain
    // failure
    expect(
      cardsOf(b, 'failed')
        .filter((c) => c.lastTestFailed)
        .map((c) => c.turnId),
    ).toEqual(['f']);
    expect(cardsOf(b, 'done')[0]!.lastTestFailed).toBe(false);
  });

  it('an errored turn whose tests failed is a failure without the "ended as done" mark', () => {
    const t = withExtra(turn({ agentId: 'a1', turnId: 'x', outcome: 'error' }), {
      tests: { runs: 1, failedRuns: 1, last: 'failed' },
    });
    const { board: b } = board({ agents: [scout], turns: [t] });
    const card = cardsOf(b, 'failed')[0]!;
    expect(card.tests).toBe('failed');
    expect(card.lastTestFailed).toBe(false);
  });

  it('says how a turn ended in plain words', () => {
    expect(outcomeWords(turn({ agentId: 'a', turnId: 't', outcome: 'stopped' }))).toBe(
      'Stopped by you',
    );
    expect(outcomeWords(turn({ agentId: 'a', turnId: 't', outcome: 'interrupted' }))).toBe(
      'The app closed first',
    );
    expect(
      outcomeWords(
        withExtra(turn({ agentId: 'a', turnId: 't' }), {
          tests: { runs: 1, failedRuns: 0, last: 'passed' },
        }),
      ),
    ).toBe('Finished, tests passed');
    expect(
      outcomeWords(
        withExtra(turn({ agentId: 'a', turnId: 't', outcome: 'error' }), {
          error: 'Command failed',
        }),
      ),
    ).toBe('Command failed');
  });

  it('an agent in an error with no failed turn today gets a card of its own, and not two', () => {
    const broken = agent(
      'b1',
      'Pip',
      { visual: 'error', label: 'Error', taskTitle: 'Run the build' },
      inAtlas,
    );
    const alone = board({ agents: [broken] }).board;
    expect(cardsOf(alone, 'failed')).toHaveLength(1);
    expect(cardsOf(alone, 'failed')[0]!.kind).toBe('error');
    const withTurn = board({
      agents: [broken],
      turns: [turn({ agentId: 'b1', turnId: 'tx', outcome: 'error' })],
    }).board;
    expect(cardsOf(withTurn, 'failed')).toHaveLength(1);
    expect(cardsOf(withTurn, 'failed')[0]!.kind).toBe('turn');
  });

  it('a turn of an agent that is gone is not drawn (there is no chat to open)', () => {
    const { board: b } = board({
      agents: [scout],
      turns: [turn({ agentId: 'gone', turnId: 'x' })],
    });
    expect(b.counts.done).toBe(0);
  });

  it('caps a long column and still counts all of it', () => {
    const many = Array.from({ length: COLUMN_CARD_CAP + 25 }, (_, i) =>
      turn({ agentId: 'a1', turnId: `t${i}`, endedAt: NOW - i * 1000 }),
    );
    const { board: b } = board({ agents: [scout], turns: many });
    const done = b.columns.find((c) => c.id === 'done')!;
    expect(done.cards).toHaveLength(COLUMN_CARD_CAP);
    expect(done.total).toBe(COLUMN_CARD_CAP + 25);
    expect(done.cards[0]!.turnId).toBe('t0');
  });

  it('shows tokens and files on a finished card', () => {
    const t = withExtra(turn({ agentId: 'a1', turnId: 't1' }), {
      usage: { input: 2000, cacheRead: 0, cacheWrite: 0, output: 400 },
    });
    const card = cardsOf(board({ agents: [scout], turns: [t] }).board, 'done')[0]!;
    expect(card.tokens).toBe(2400);
    expect(card.tokensLabel).toBe('2.4k tokens');
    expect(card.files).toBe(2);
    expect(card.durationMs).toBe(300_000);
  });
});

describe('Queued', () => {
  const scout = agent(
    'a1',
    'Scout',
    { busy: true, visual: 'thinking', label: 'Thinking' },
    inAtlas,
  );

  it('lists the waiting messages in the order they will run, with their place', () => {
    const { board: b } = board({
      agents: [scout],
      queue: queueOf('a1', ['first', 'second', 'third']),
    });
    const cards = cardsOf(b, 'queued');
    expect(cards.map((c) => c.title)).toEqual(['first', 'second', 'third']);
    expect(cards.map((c) => c.queue!.index)).toEqual([0, 1, 2]);
    expect(cards[0]!.queue!.count).toBe(3);
    expect(cards[0]!.queue!.agentId).toBe('a1');
  });

  it('a failed or expired message is in Failed; a done one is not on the board', () => {
    const q = queueOf('a1', ['x', 'y', 'z']);
    const items = q.agents[0]!.items;
    items[0] = { ...items[0]!, status: 'failed', endedAt: NOW - 1000 };
    items[1] = { ...items[1]!, status: 'expired', endedAt: NOW - 2000 };
    items[2] = { ...items[2]!, status: 'done', endedAt: NOW - 3000 };
    const { board: b } = board({ agents: [scout], queue: q });
    expect(cardsOf(b, 'queued')).toHaveLength(0);
    expect(cardsOf(b, 'failed').map((c) => c.detail)).toEqual([
      expect.stringMatching(/Failed|Waiting/),
      'Expired before it started',
    ]);
  });
});

describe('workflow runs', () => {
  const a = agent('a', 'A', {}, inAtlas);
  it('one grouped card with the steps, in the column its state says', () => {
    const running = wfRun({ id: 'r', currentStep: 1 });
    const b1 = board({ agents: [a], workflowRuns: [running] }).board;
    const card = cardsOf(b1, 'working')[0]!;
    expect(card.kind).toBe('workflow');
    expect(card.workflow!.steps.map((s) => s.name)).toEqual(['Plan', 'Build', 'Test']);
    expect(card.detail).toBe('Step 2 of 3: Build');

    const done = wfRun({ id: 'd', status: 'done', finishedAt: NOW - 1000, currentStep: null });
    expect(cardsOf(board({ agents: [a], workflowRuns: [done] }).board, 'done')).toHaveLength(1);

    const stopped = wfRun({
      id: 's',
      status: 'stopped',
      finishedAt: NOW - 1000,
      currentStep: null,
    });
    expect(cardsOf(board({ agents: [a], workflowRuns: [stopped] }).board, 'failed')).toHaveLength(
      1,
    );

    const failed = wfRun({
      id: 'f',
      status: 'paused',
      pause: { reason: 'step_failed', message: 'x' },
    });
    const fc = cardsOf(board({ agents: [a], workflowRuns: [failed] }).board, 'failed')[0]!;
    expect(fc.detail).toBe('A step failed');
  });

  it('yesterday’s finished run is gone, a run held since yesterday stays', () => {
    const old = wfRun({ id: 'o', status: 'done', finishedAt: DAY - 1000, currentStep: null });
    const held = wfRun({
      id: 'h',
      status: 'paused',
      startedAt: DAY - 9_000_000,
      pause: { reason: 'step_failed', message: 'x' },
    });
    const b = board({ agents: [a], workflowRuns: [old, held] }).board;
    expect(b.counts.done).toBe(0);
    expect(b.counts.failed).toBe(1);
  });

  it('shows only the runs that touch the project in view', () => {
    const run = wfRun({ id: 'r' }); // its steps are Atlas's agent "a"
    const ledgerOnly = board(
      { agents: [agent('l', 'L', {}, inLedger), a], workflowRuns: [run] },
      { ...NO_BOARD_FILTER, roomId: 'ledger' },
    ).board;
    expect(ledgerOnly.counts.working).toBe(0);
    const atlasOnly = board(
      { agents: [agent('l', 'L', {}, inLedger), a], workflowRuns: [run] },
      { ...NO_BOARD_FILTER, roomId: 'atlas' },
    ).board;
    expect(atlasOnly.counts.working).toBe(1);
  });
});

describe('filters', () => {
  const agents = [
    agent('a', 'Scout', { busy: true, visual: 'thinking', label: 'Thinking' }, inAtlas),
    agent(
      'b',
      'Mika',
      { busy: true, visual: 'thinking', label: 'Thinking' },
      { ...inAtlas, adapter: 'codex-cli' },
    ),
    agent('c', 'Juno', { busy: true, visual: 'thinking', label: 'Thinking' }, inLedger),
  ];

  it('a project narrows the board to its agents; null is every project', () => {
    expect(board({ agents }).board.counts.working).toBe(3);
    expect(board({ agents }, { ...NO_BOARD_FILTER, roomId: 'atlas' }).board.counts.working).toBe(2);
    expect(board({ agents }, { ...NO_BOARD_FILTER, roomId: 'ledger' }).board.counts.working).toBe(
      1,
    );
  });

  it('by agent and by engine, on top of the project', () => {
    const f = { roomId: 'atlas', agentId: 'b', engine: null };
    expect(cardsOf(board({ agents }, f).board, 'working').map((c) => c.who!.name)).toEqual([
      'Mika',
    ]);
    const e = { roomId: null, agentId: null, engine: 'Codex' };
    expect(cardsOf(board({ agents }, e).board, 'working').map((c) => c.who!.name)).toEqual([
      'Mika',
    ]);
    expect(isBoardFiltered(e)).toBe(true);
    expect(isBoardFiltered(NO_BOARD_FILTER)).toBe(false);
  });

  it('lists the agents and engines of the scope (not of the other projects)', () => {
    const b = board({ agents }, { ...NO_BOARD_FILTER, roomId: 'ledger' }).board;
    expect(b.agents.map((x) => x.name)).toEqual(['Juno']);
    expect(b.engines.map((x) => x.engine)).toEqual(['Practice']);
    const all = board({ agents }).board;
    expect(all.engines.map((x) => x.engine).sort()).toEqual(['Codex', 'Practice']);
  });

  it('drops an agent or engine that is not in the scope any more, instead of showing an empty board', () => {
    const stale = { roomId: 'ledger', agentId: 'a', engine: 'Codex' };
    const b = board({ agents }, stale).board;
    expect(b.filter).toEqual({ roomId: 'ledger', agentId: null, engine: null });
    expect(b.counts.working).toBe(1);
    expect(normalizeFilter({ roomId: null, agentId: 'zzz', engine: 'x' }, [], [])).toEqual(
      NO_BOARD_FILTER,
    );
  });
});

describe('queue drops', () => {
  const agents = [
    agent('a', 'Scout', {}, inAtlas),
    agent('b', 'Mika', {}, inAtlas),
    agent('c', 'Juno', {}, inLedger),
    agent('t', 'Term', {}, { ...inAtlas, adapter: 'external' }),
  ];
  const rows = board({ agents }).rows;

  it('moves only within the same project and never to a terminal session', () => {
    expect(moveTargets(rows, 'a').map((x) => x.agentId)).toEqual(['b']);
    expect(moveTargets(rows, 'c')).toEqual([]);
    expect(moveTargets(rows, 'nobody')).toEqual([]);
  });

  it('dropped on a card of the same line: reorder to that place', () => {
    expect(
      resolveQueueDrop(
        rows,
        { itemId: 'q0', agentId: 'a', index: 0 },
        { agentId: 'a', queueIndex: 2 },
      ),
    ).toEqual({ kind: 'reorder', agentId: 'a', itemId: 'q0', toIndex: 2 });
    expect(
      resolveQueueDrop(
        rows,
        { itemId: 'q0', agentId: 'a', index: 1 },
        { agentId: 'a', queueIndex: 1 },
      ),
    ).toEqual({ kind: 'none' });
    expect(
      resolveQueueDrop(
        rows,
        { itemId: 'q0', agentId: 'a', index: 1 },
        { agentId: 'a', queueIndex: null },
      ),
    ).toEqual({ kind: 'none' });
  });

  it('dropped on another agent of the project: move the message to it', () => {
    expect(
      resolveQueueDrop(
        rows,
        { itemId: 'q0', agentId: 'a', index: 0 },
        { agentId: 'b', queueIndex: null },
      ),
    ).toEqual({ kind: 'move', itemId: 'q0', toAgentId: 'b' });
  });

  it('dropped on an agent of another project or a terminal session: nothing', () => {
    for (const to of ['c', 't', 'ghost'])
      expect(
        resolveQueueDrop(
          rows,
          { itemId: 'q0', agentId: 'a', index: 0 },
          { agentId: to, queueIndex: 0 },
        ),
      ).toEqual({ kind: 'none' });
  });
});

describe('words', () => {
  it('names the engine a recorded turn ran on', () => {
    expect(engineLabelOfTurn('claude-cli')).toBe('Claude Code');
    expect(engineLabelOfTurn('mock')).toBe('Practice');
    expect(engineLabelOfTurn(undefined)).toBe('');
    expect(engineLabelOfTurn('unheard-of')).toBe('');
  });

  it('a card reads as one sentence', () => {
    const { board: b } = board({
      agents: [
        agent(
          'a',
          'Scout',
          { busy: true, visual: 'thinking', label: 'Thinking', taskTitle: 'Fix it' },
          inAtlas,
        ),
      ],
    });
    expect(cardLabel(cardsOf(b, 'working')[0]!)).toBe('Scout, working: Fix it. Thinking');
  });
});

describe('speed', () => {
  it('builds a board for thirty agents and three thousand turns in well under a frame budget', () => {
    const agents = Array.from({ length: 30 }, (_, i) =>
      agent(
        `a${i}`,
        `Agent ${i}`,
        i % 3 === 0 ? { busy: true, visual: 'editing', label: 'Editing x.ts' } : {},
        i < 15 ? inAtlas : inLedger,
      ),
    );
    const turns = Array.from({ length: 3000 }, (_, i) =>
      turn({
        agentId: `a${i % 30}`,
        turnId: `t${i}`,
        endedAt: NOW - i * 10_000,
        outcome: i % 17 === 0 ? 'error' : 'done',
      }),
    );
    const { rows, inputs } = board({ agents, turns });
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) buildBoardOnce(inputs, rows);
    const each = (performance.now() - t0) / 20;
    expect(each).toBeLessThan(25);
  });
});

function buildBoardOnce(inputs: BoardInputs, rows: DashRow[]) {
  return buildBoard({ ...inputs, rows }, NO_BOARD_FILTER);
}

function wfRun(over: Partial<WorkflowRunView> = {}): WorkflowRunView {
  const step = (position: number, name: string, status: string) =>
    ({
      position,
      stepId: `s${position}`,
      name,
      kind: 'agent',
      depth: 0,
      agentId: 'a',
      agentName: 'A',
      status,
      turnId: null,
      runs: 1,
      instruction: '',
      instructionFinal: false,
      resultExcerpt: '',
    }) as never;
  return {
    id: 'run',
    workflowId: 'wf',
    workflowName: 'Ship it',
    status: 'running',
    pause: null,
    input: '',
    startedAt: NOW - 120_000,
    finishedAt: null,
    currentStep: 0,
    steps: [step(0, 'Plan', 'done'), step(1, 'Build', 'running'), step(2, 'Test', 'waiting')],
    canRetry: false,
    kind: 'manual',
    grantId: null,
    triggerEventId: null,
    turnsUsed: 1,
    worstCaseTurns: 3,
    turnBudget: 5,
    gate: null,
    timeline: [],
    ...over,
  };
}
