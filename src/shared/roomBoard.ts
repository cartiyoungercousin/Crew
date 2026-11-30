import type { HelperRow } from './helpers';
import { helperKey } from './helperAgents';
import type { NeedsItem, DashRow } from './dashboard';
import type { ReviewItem } from './review';
import type { TurnSummary } from './runRecord';
import { compactTokens } from './monitor';
import { orderItems, previewText } from './queue/model';
import { isFinished, isLive, type QueueSnapshot, type QueueStatus } from './queue/types';
import { tokenTotal } from './tokenStats';
import type { WorkflowRunStepView, WorkflowRunView, WorkflowStepStatus } from './workflow';
import { ENGINE_INFO, isEngine } from './engines';

export type BoardColumnId = 'queued' | 'working' | 'needs' | 'review' | 'done' | 'failed';

export interface ColumnDef {
  id: BoardColumnId;
  title: string;
  // What the column is, for the tooltip.
  hint: string;
  empty: string;
}

export const BOARD_COLUMNS: readonly ColumnDef[] = [
  {
    id: 'queued',
    title: 'Queued',
    hint: 'Messages waiting in an agent’s queue, in the order they will run',
    empty: 'Nothing is waiting in a queue.',
  },
  {
    id: 'working',
    title: 'Working',
    hint: 'Turns that are running now, with the step each one is on',
    empty: 'Nobody is working.',
  },
  {
    id: 'needs',
    title: 'Needs you',
    hint: 'Requests waiting for your yes or no',
    empty: 'Nothing is waiting for you.',
  },
  {
    id: 'review',
    title: 'Review',
    hint: 'Finished work whose changes wait for a look',
    empty: 'Nothing to review.',
  },
  {
    id: 'done',
    title: 'Done today',
    hint: 'Turns that finished well today',
    empty: 'Nothing has finished today.',
  },
  {
    id: 'failed',
    title: 'Failed or stopped',
    hint: 'Turns that failed, were stopped or ended with failing tests today',
    empty: 'Nothing failed today.',
  },
];

export const COLUMN_CARD_CAP = 40;
export const FEED_KEEP = 200;

export interface BoardWho {
  agentId: string;
  name: string;
  color: string;
  characterId: string | null;
  terminal: boolean;
  /** "Claude Code", "Codex", "Gemini CLI", "Practice" or "" */
  engine: string;
  roomId: string | null;
  roomName: string;
}

export interface BoardHelper {
  id: string;
  title: string;
  state: HelperRow['state'];
}

export interface BoardStep {
  name: string;
  status: WorkflowStepStatus;
  agentName: string;
}

export type BoardCardKind =
  'turn' | 'queued' | 'approval' | 'offtrack' | 'review' | 'workflow' | 'error' | 'helper';

// A helper's card (a session's subagent): linked to its lead, read only (its panel opens with
// `key`)
export interface HelperCardInfo {
  key: string;
  leadName: string;
  /** Its type ("general-purpose", "Rita (code-reviewer)") */
  type: string;
  model?: string;
  background: boolean;
  nested: boolean;
}

export interface QueuedInfo {
  itemId: string;
  agentId: string;
  /** Place in the agent's own line (0 = next) */
  index: number;
  count: number;
  status: QueueStatus;
  pinned: boolean;
}

export interface WorkflowInfo {
  runId: string;
  name: string;
  status: WorkflowRunView['status'];
  steps: BoardStep[];
  /** 0-based position of the step being driven, or null */
  currentStep: number | null;
  /** why it is held ("A step failed", "Waiting at a gate"), or null */
  held: string | null;
  turnsUsed: number;
}

export interface BoardCard {
  // Stable for the life of the card: it is how the board keeps a card where it is while others come
  // and go.
  key: string;
  column: BoardColumnId;
  kind: BoardCardKind;
  who: BoardWho | null;
  title: string;
  detail: string;
  startedAt: number | null;
  endedAt: number | null;
  durationMs: number | null;
  running: boolean;
  tokens: number | null;
  tokensLabel: string | null;
  files: number;
  fileNames: string[];
  tests: 'passed' | 'failed' | null;
  /** The agent's own task list progress while it works */
  progress: { done: number; total: number } | null;
  helpers: BoardHelper[];
  helperCount: number;
  turnId: string | null;
  canStop: boolean;
  queue?: QueuedInfo;
  need?: NeedsItem;
  reviewId?: string;
  workflow?: WorkflowInfo;
  helper?: HelperCardInfo;
  at: number;
  // For the sort of agents inside a column (not shown).
  order: number;
}

export interface BoardColumn {
  id: BoardColumnId;
  title: string;
  cards: BoardCard[];
  /** How many there are before the cap */
  total: number;
}

export interface AgentOption {
  agentId: string;
  name: string;
  roomName: string;
}

export interface EngineOption {
  /** The engine's label ("Claude Code"), which is also the filter value */
  engine: string;
  agents: number;
}

export interface BoardFilter {
  /** The project, or null for every project */
  roomId: string | null;
  agentId: string | null;
  engine: string | null;
}

export const NO_BOARD_FILTER: BoardFilter = { roomId: null, agentId: null, engine: null };

export interface RoomBoard {
  columns: BoardColumn[];
  /** Counts of the whole board (what is in the scope, with the agent and engine filters applied) */
  counts: Record<BoardColumnId, number>;
  // The agents of the scope (for the agent filter), the engines of the scope.
  agents: AgentOption[];
  engines: EngineOption[];
  filter: BoardFilter;
  noAgents: boolean;
  /** Agents in the scope, and how many of them work or wait for the user (for the header) */
  summary: { agents: number; working: number; needsYou: number };
}

export interface BoardInputs {
  rows: readonly DashRow[];
  needs: readonly NeedsItem[];
  queue: QueueSnapshot;
  turns: readonly TurnSummary[];
  reviews: readonly ReviewItem[];
  workflowRuns: readonly WorkflowRunView[];
  dayStart: number;
}

const clip = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
};

const TITLE_MAX = 90;

function whoOf(row: DashRow): BoardWho {
  return {
    agentId: row.agentId,
    name: row.name,
    color: row.color,
    characterId: row.characterId,
    terminal: row.terminal,
    engine: row.engine,
    roomId: row.roomId,
    roomName: row.roomName,
  };
}

// The engine label a recorded turn ran on ("claude-cli" -> "Claude Code", "mock" -> "Practice"), or
// "".
export function engineLabelOfTurn(engine: string | undefined): string {
  if (engine === undefined) return '';
  if (engine === 'mock') return 'Practice';
  return isEngine(engine) ? ENGINE_INFO[engine].label : '';
}

function helperChips(row: DashRow): { chips: BoardHelper[]; count: number } {
  const live = row.helpers.filter((h) => h.state === 'running');
  const rest = row.helpers.filter((h) => h.state !== 'running');
  const all = [...live, ...rest];
  return {
    chips: all.slice(0, 4).map((h) => ({ id: h.id, title: h.title, state: h.state })),
    count: all.length,
  };
}

const usageOf = (turn: TurnSummary): number | null => {
  const usage = turn.extra?.usage;
  if (!usage) return null;
  const total = tokenTotal(usage);
  return total > 0 ? total : null;
};

const testsOf = (turn: TurnSummary | undefined): 'passed' | 'failed' | null =>
  turn?.extra?.tests?.last ?? null;

const endOf = (turn: TurnSummary): number => turn.endedAt ?? turn.startedAt + turn.durationMs;

const base = (
  card: Partial<BoardCard> & Pick<BoardCard, 'key' | 'column' | 'kind' | 'title'>,
): BoardCard => ({
  who: null,
  detail: '',
  startedAt: null,
  endedAt: null,
  durationMs: null,
  running: false,
  tokens: null,
  tokensLabel: null,
  files: 0,
  fileNames: [],
  tests: null,
  progress: null,
  helpers: [],
  helperCount: 0,
  turnId: null,
  canStop: false,
  at: 0,
  order: 0,
  ...card,
});

export function outcomeWords(turn: TurnSummary): string {
  const tests = turn.extra?.tests;
  if (tests?.last === 'failed') {
    return tests.failedTests !== undefined ? `Tests failed (${tests.failedTests})` : 'Tests failed';
  }
  switch (turn.outcome) {
    case 'error':
      return turn.extra?.error ? clip(turn.extra.error, 80) : 'Stopped with an error';
    case 'denied':
      return 'Stopped after a denial';
    case 'stopped':
      return 'Stopped by you';
    case 'interrupted':
      return 'The app closed first';
    case 'done':
      return tests?.last === 'passed' ? 'Finished, tests passed' : 'Finished';
    default:
      return '';
  }
}

function turnCard(
  turn: TurnSummary,
  who: BoardWho | null,
  order: number,
  column: BoardColumnId,
): BoardCard {
  const tokens = usageOf(turn);
  return base({
    key: `turn:${turn.agentId}:${turn.turnId}`,
    column,
    kind: 'turn',
    who,
    title: clip(turn.title, TITLE_MAX) || 'Untitled turn',
    detail: outcomeWords(turn),
    startedAt: turn.startedAt,
    endedAt: endOf(turn),
    durationMs: turn.durationMs,
    tokens,
    tokensLabel: tokens === null ? null : `${compactTokens(tokens)} tokens`,
    files: turn.fileCount,
    fileNames: turn.files,
    tests: testsOf(turn),
    helperCount: turn.helperCount,
    turnId: turn.turnId,
    at: endOf(turn),
    order,
  });
}

const HELD_WORDS: Record<string, string> = {
  owner: 'Paused by you',
  step_failed: 'A step failed',
  gate: 'Waiting at a gate for you',
  budget: 'Used its turn budget',
  guard: 'A guard rule blocked a step',
};

function workflowCard(run: WorkflowRunView, rowsById: ReadonlyMap<string, DashRow>): BoardCard {
  const steps: BoardStep[] = run.steps.map((s: WorkflowRunStepView) => ({
    name: s.name,
    status: s.status,
    agentName: s.agentName,
  }));
  const gate = run.gate !== null || run.pause?.reason === 'gate';
  const failed = run.pause?.reason === 'step_failed';
  const held = run.pause ? (HELD_WORDS[run.pause.reason] ?? run.pause.message) : null;
  const column: BoardColumnId =
    run.status === 'done'
      ? 'done'
      : run.status === 'stopped'
        ? 'failed'
        : gate
          ? 'needs'
          : failed
            ? 'failed'
            : 'working';
  const current = run.currentStep !== null ? run.steps[run.currentStep] : undefined;
  const firstAgent = run.steps.map((s) => rowsById.get(s.agentId)).find((r) => r !== undefined);
  const ended = run.finishedAt;
  return base({
    key: `wf:${run.id}`,
    column,
    kind: 'workflow',
    who: null,
    title: run.workflowName,
    detail:
      held !== null && column !== 'working'
        ? held
        : current
          ? `Step ${current.position + 1} of ${run.steps.length}: ${current.name}`
          : run.status === 'done'
            ? 'Every step finished'
            : run.status === 'stopped'
              ? (run.error ?? 'The run was stopped')
              : '',
    startedAt: run.startedAt,
    endedAt: ended,
    durationMs: ended !== null ? ended - run.startedAt : null,
    running: ended === null,
    at: ended ?? run.startedAt,
    order: firstAgent?.order ?? 0,
    workflow: {
      runId: run.id,
      name: run.workflowName,
      status: run.status,
      steps,
      currentStep: run.currentStep,
      held,
      turnsUsed: run.turnsUsed,
    },
  });
}

const newestFirst = (a: BoardCard, b: BoardCard): number =>
  b.at - a.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
const oldestFirst = (a: BoardCard, b: BoardCard): number =>
  a.at - b.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

export function normalizeFilter(
  filter: BoardFilter,
  agents: readonly AgentOption[],
  engines: readonly EngineOption[],
): BoardFilter {
  return {
    roomId: filter.roomId,
    agentId:
      filter.agentId !== null && agents.some((a) => a.agentId === filter.agentId)
        ? filter.agentId
        : null,
    engine:
      filter.engine !== null && engines.some((e) => e.engine === filter.engine)
        ? filter.engine
        : null,
  };
}

export function isBoardFiltered(filter: BoardFilter): boolean {
  return filter.agentId !== null || filter.engine !== null;
}

export function buildBoard(inputs: BoardInputs, filter: BoardFilter = NO_BOARD_FILTER): RoomBoard {
  const scoped = inputs.rows.filter((r) => filter.roomId === null || r.roomId === filter.roomId);
  const agentOptions: AgentOption[] = scoped.map((r) => ({
    agentId: r.agentId,
    name: r.name,
    roomName: r.roomName,
  }));
  const engineCounts = new Map<string, number>();
  for (const r of scoped) {
    if (r.engine === '') continue;
    engineCounts.set(r.engine, (engineCounts.get(r.engine) ?? 0) + 1);
  }
  const engineOptions: EngineOption[] = [...engineCounts]
    .map(([engine, agents]) => ({ engine, agents }))
    .sort((a, b) => b.agents - a.agents || a.engine.localeCompare(b.engine));
  const applied = normalizeFilter(filter, agentOptions, engineOptions);

  const rows = scoped.filter(
    (r) =>
      (applied.agentId === null || r.agentId === applied.agentId) &&
      (applied.engine === null || r.engine === applied.engine),
  );
  const rowsById = new Map(rows.map((r) => [r.agentId, r]));

  const cards: BoardCard[] = [];

  // ---- the recorded turns: the running one of each agent, the finished ones of today, the pending
  // review's
  const running = new Map<string, TurnSummary>();
  const pendingReview = new Map<string, ReviewItem>();
  for (const review of inputs.reviews) {
    if (review.status === 'pending')
      pendingReview.set(`${review.agentId}:${review.turnId}`, review);
  }
  const turnByKey = new Map<string, TurnSummary>();
  const failedToday = new Set<string>();
  let finished = 0;
  let failed = 0;
  const done: BoardCard[] = [];
  const bad: BoardCard[] = [];
  for (const turn of inputs.turns) {
    const row = rowsById.get(turn.agentId);
    if (!row) continue;
    turnByKey.set(`${turn.agentId}:${turn.turnId}`, turn);
    if (turn.outcome === 'running') {
      const had = running.get(turn.agentId);
      if (!had || turn.startedAt > had.startedAt) running.set(turn.agentId, turn);
      continue;
    }
    if (endOf(turn) < inputs.dayStart) continue;
    if (pendingReview.has(`${turn.agentId}:${turn.turnId}`)) continue; // its card is in Review
    const isBad = turn.outcome !== 'done' || turn.extra?.tests?.last === 'failed';
    if (isBad) {
      failedToday.add(turn.agentId);
      if (failed++ < FEED_KEEP) bad.push(turnCard(turn, whoOf(row), row.order, 'failed'));
    } else if (finished++ < FEED_KEEP) {
      done.push(turnCard(turn, whoOf(row), row.order, 'done'));
    }
  }

  // ---- Working: one card for every agent that is running a turn now
  for (const row of rows) {
    if (!row.busy) continue;
    const turn = running.get(row.agentId);
    const { chips, count } = helperChips(row);
    const since = turn?.startedAt ?? row.timing.turnStartedAt ?? row.timing.stateSince;
    const title = clip(turn?.title || row.task || '', TITLE_MAX);
    const waiting = row.approvals.length;
    cards.push(
      base({
        key: `agent:${row.agentId}`,
        column: 'working',
        kind: 'turn',
        who: whoOf(row),
        title: title || `${row.name} is working`,
        detail:
          waiting > 0
            ? `Waiting for you: ${waiting} ${waiting === 1 ? 'request' : 'requests'}`
            : row.activity,
        startedAt: since,
        running: true,
        files: row.filesChanged.length,
        fileNames: row.filesChanged,
        tests: testsOf(turn),
        progress: row.steps ? { done: row.steps.done, total: row.steps.total } : null,
        helpers: chips,
        helperCount: count,
        turnId: turn?.turnId ?? null,
        canStop: row.canStop,
        at: since ?? 0,
        order: row.order,
      }),
    );
  }

  // ---- helpers: each of an agent's helpers (subagents) is work of its own, linked to its lead
  for (const row of rows) {
    for (const h of row.helpers) {
      const ended = h.state !== 'running';
      if (ended && (h.endedAt ?? 0) < inputs.dayStart) continue;
      const card = base({
        key: `helper:${row.agentId}:${h.id}`,
        column: h.state === 'running' ? 'working' : h.state === 'failed' ? 'failed' : 'done',
        kind: 'helper',
        who: whoOf(row),
        title: clip(h.detail || h.title, TITLE_MAX) || 'Helper',
        detail: ended ? (h.state === 'failed' ? 'Failed' : 'Finished') : h.label || 'Working',
        startedAt: h.startedAt ?? null,
        endedAt: h.endedAt ?? null,
        durationMs:
          ended && h.startedAt !== undefined && h.endedAt !== undefined
            ? h.endedAt - h.startedAt
            : null,
        running: !ended,
        helper: {
          key: helperKey(row.agentId, h.id),
          leadName: row.name,
          type: h.title,
          ...(h.model !== undefined ? { model: h.model } : {}),
          background: h.background,
          nested: h.depth > 0,
        },
        at: (ended ? h.endedAt : h.startedAt) ?? 0,
        order: row.order,
      });
      if (card.column === 'working') cards.push(card);
      else if (card.column === 'failed') bad.push(card);
      else done.push(card);
    }
  }

  // ---- Needs you: the requests that wait
  for (const need of inputs.needs) {
    if (need.kind !== 'approval') continue;
    const row = rowsById.get(need.agentId);
    if (!row) continue;
    cards.push(
      base({
        key: `need:${need.id}`,
        column: 'needs',
        kind: 'approval',
        who: whoOf(row),
        title: need.summary,
        detail: need.danger ?? '',
        startedAt: need.since,
        running: need.since !== null,
        need,
        canStop: row.canStop,
        at: need.since ?? 0,
        order: row.order,
      }),
    );
  }

  // ---- Needs you, quieter: an agent that looks off track (the same rows as an approval, an amber
  // tag, Dismiss)
  for (const need of inputs.needs) {
    if (need.kind !== 'offtrack') continue;
    const row = rowsById.get(need.agentId);
    if (!row) continue;
    cards.push(
      base({
        key: `need:${need.id}`,
        column: 'needs',
        kind: 'offtrack',
        who: whoOf(row),
        title: need.summary,
        startedAt: need.since,
        running: need.since !== null,
        need,
        canStop: row.canStop,
        at: need.since ?? 0,
        order: row.order,
      }),
    );
  }

  // ---- Review: finished turns whose changes wait for a look
  for (const review of inputs.reviews) {
    if (review.status !== 'pending') continue;
    const row = rowsById.get(review.agentId);
    if (!row) continue;
    const turn = turnByKey.get(`${review.agentId}:${review.turnId}`);
    const tokens = turn ? usageOf(turn) : null;
    cards.push(
      base({
        key: `review:${review.id}`,
        column: 'review',
        kind: 'review',
        who: whoOf(row),
        title: clip(review.title, TITLE_MAX) || 'Changes to review',
        detail: `${review.files.length} ${review.files.length === 1 ? 'file' : 'files'} changed`,
        startedAt: turn?.startedAt ?? review.createdAt,
        endedAt: review.createdAt,
        durationMs: turn?.durationMs ?? null,
        tokens,
        tokensLabel: tokens === null ? null : `${compactTokens(tokens)} tokens`,
        files: review.files.length,
        fileNames: review.files.slice(0, 4),
        tests: testsOf(turn),
        helperCount: turn?.helperCount ?? 0,
        turnId: review.turnId,
        reviewId: review.id,
        at: review.createdAt,
        order: row.order,
      }),
    );
  }

  // ---- Queued, and queued messages that failed
  for (const agentQueue of inputs.queue.agents) {
    const row = rowsById.get(agentQueue.agentId);
    if (!row) continue;
    const waiting = orderItems(agentQueue.items.filter((i) => isLive(i.status)));
    waiting.forEach((item, index) => {
      cards.push(
        base({
          key: `queue:${item.id}`,
          column: 'queued',
          kind: 'queued',
          who: whoOf(row),
          title: previewText(item.text, TITLE_MAX),
          detail: item.reason,
          startedAt: item.createdAt,
          queue: {
            itemId: item.id,
            agentId: row.agentId,
            index,
            count: waiting.length,
            status: item.status,
            pinned: item.pinned,
          },
          at: item.createdAt,
          order: row.order,
        }),
      );
    });
    for (const item of agentQueue.items) {
      if (!isFinished(item.status) || (item.status !== 'failed' && item.status !== 'expired'))
        continue;
      const at = item.endedAt ?? item.createdAt;
      if (at < inputs.dayStart) continue;
      bad.push(
        base({
          key: `queue:${item.id}`,
          column: 'failed',
          kind: 'queued',
          who: whoOf(row),
          title: previewText(item.text, TITLE_MAX),
          detail: item.status === 'expired' ? 'Expired before it started' : item.reason || 'Failed',
          startedAt: item.createdAt,
          endedAt: at,
          at,
          order: row.order,
        }),
      );
    }
  }

  // ---- an agent that is in an error and has no failed turn today: its own card (the row says what
  // happened)
  for (const need of inputs.needs) {
    if (need.kind !== 'error' || failedToday.has(need.agentId)) continue;
    const row = rowsById.get(need.agentId);
    if (!row) continue;
    bad.push(
      base({
        key: `error:${need.agentId}`,
        column: 'failed',
        kind: 'error',
        who: whoOf(row),
        title: clip(row.task, TITLE_MAX) || `${row.name} stopped`,
        detail: need.summary,
        startedAt: need.since,
        at: need.since ?? 0,
        order: row.order,
      }),
    );
  }

  // ---- workflow runs: one grouped card, in the column its state says
  for (const run of inputs.workflowRuns) {
    const touches = run.steps.some((s) => rowsById.has(s.agentId));
    const scopeless = filter.roomId === null && applied.agentId === null && applied.engine === null;
    if (!touches && !(scopeless && run.steps.every((s) => s.agentId === ''))) continue;
    const card = workflowCard(run, rowsById);
    // a finished run belongs to the day it ended on
    if (run.finishedAt !== null && run.finishedAt < inputs.dayStart) continue;
    cards.push(card);
  }

  const byColumn = new Map<BoardColumnId, BoardCard[]>(BOARD_COLUMNS.map((c) => [c.id, []]));
  for (const card of [...cards, ...done, ...bad]) byColumn.get(card.column)!.push(card);

  const sorters: Record<BoardColumnId, (a: BoardCard, b: BoardCard) => number> = {
    queued: (a, b) =>
      a.order - b.order || (a.queue?.index ?? 0) - (b.queue?.index ?? 0) || oldestFirst(a, b),
    // an agent's own card first, then its helpers in the order they started
    working: (a, b) =>
      a.order - b.order ||
      Number(a.kind === 'helper') - Number(b.kind === 'helper') ||
      (a.kind === 'helper' ? a.at - b.at : 0) ||
      (a.key < b.key ? -1 : 1),
    // what waits for an answer first, the quieter off-track cards after it
    needs: (a, b) =>
      Number(a.kind === 'offtrack') - Number(b.kind === 'offtrack') || oldestFirst(a, b),
    review: oldestFirst,
    done: newestFirst,
    failed: newestFirst,
  };

  const counts = {} as Record<BoardColumnId, number>;
  const columns: BoardColumn[] = BOARD_COLUMNS.map((def) => {
    const list = byColumn.get(def.id)!.sort(sorters[def.id]);
    counts[def.id] = list.length;
    return {
      id: def.id,
      title: def.title,
      cards: list.slice(0, COLUMN_CARD_CAP),
      total: list.length,
    };
  });

  return {
    columns,
    counts,
    agents: agentOptions,
    engines: engineOptions,
    filter: applied,
    noAgents: scoped.length === 0,
    summary: {
      agents: rows.length,
      working: rows.filter((r) => r.bucket === 1).length,
      needsYou: rows.filter((r) => r.bucket === 0).length,
    },
  };
}

export function moveTargets(rows: readonly DashRow[], fromAgentId: string): AgentOption[] {
  const from = rows.find((r) => r.agentId === fromAgentId);
  if (!from || from.roomId === null) return [];
  return rows
    .filter((r) => r.agentId !== fromAgentId && r.roomId === from.roomId && !r.terminal)
    .map((r) => ({ agentId: r.agentId, name: r.name, roomName: r.roomName }));
}

export type QueueDrop =
  | { kind: 'reorder'; agentId: string; itemId: string; toIndex: number }
  | { kind: 'move'; itemId: string; toAgentId: string }
  | { kind: 'none' };

export function resolveQueueDrop(
  rows: readonly DashRow[],
  dragged: { itemId: string; agentId: string; index: number },
  target: { agentId: string; queueIndex: number | null },
): QueueDrop {
  if (target.agentId === dragged.agentId) {
    if (target.queueIndex === null || target.queueIndex === dragged.index) return { kind: 'none' };
    return {
      kind: 'reorder',
      agentId: dragged.agentId,
      itemId: dragged.itemId,
      toIndex: target.queueIndex,
    };
  }
  const ok = moveTargets(rows, dragged.agentId).some((t) => t.agentId === target.agentId);
  return ok
    ? { kind: 'move', itemId: dragged.itemId, toAgentId: target.agentId }
    : { kind: 'none' };
}

// "Claude Code" -> "Claude", "Codex" -> "Codex"
export function engineShortOfLabel(label: string): string {
  for (const info of Object.values(ENGINE_INFO)) if (info.label === label) return info.short;
  return label;
}

export function cardLabel(card: BoardCard): string {
  const who = card.helper
    ? `Helper of ${card.helper.leadName}, `
    : card.who
      ? `${card.who.name}, `
      : '';
  const state: Record<BoardColumnId, string> = {
    queued: 'queued',
    working: 'working',
    needs: 'needs you',
    review: 'waiting for review',
    done: 'finished',
    failed: 'failed or stopped',
  };
  return `${who}${state[card.column]}: ${card.title}${card.detail ? `. ${card.detail}` : ''}`;
}

export function boardHeadline(board: RoomBoard): string {
  const parts: string[] = [];
  const w = board.counts.working;
  if (w > 0) parts.push(`${w} working`);
  const n = board.counts.needs;
  if (n > 0) parts.push(`${n} ${n === 1 ? 'needs' : 'need'} you`);
  const q = board.counts.queued;
  if (q > 0) parts.push(`${q} queued`);
  return parts.length > 0 ? parts.join(', ') : 'All quiet';
}
