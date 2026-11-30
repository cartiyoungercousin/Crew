import {
  stepDuration,
  stepEnd,
  stepFailed,
  stepWait,
  lastActivity,
  type RunOutcome,
  type RunStep,
  type RunTurn,
} from './runRecord';
import { clipLine } from './runSafe';

export type FlowStatus =
  'ok' | 'failed' | 'running' | 'waiting' | 'cut' | 'denied' | 'blocked' | 'neutral';

export type FlowIcon =
  | 'prompt'
  | 'read'
  | 'edit'
  | 'command'
  | 'web'
  | 'search'
  | 'helper'
  | 'plan'
  | 'other'
  | 'ask'
  | 'message'
  | 'error'
  | 'compaction'
  | 'limit'
  | 'note'
  | 'instructions'
  | 'group'
  | 'end';

export type FlowKind =
  'prompt' | 'tool' | 'helper' | 'approval' | 'group' | 'message' | 'mark' | 'end';

export interface FlowNode {
  id: string;
  kind: FlowKind;
  stepId?: string;
  /** For a collapsed run: the ids of the steps folded into it */
  members?: string[];
  title: string;
  // The second line: a duration, a count, a short fact.
  detail: string;
  icon: FlowIcon;
  status: FlowStatus;
  at: number;
  end?: number;
  depth: number;
  final?: boolean;
}

export interface FlowEntry {
  chain: FlowNode[];
  lane?: FlowCell[];
}

export type FlowCell = FlowEntry[];

export interface RunFlow {
  turn: RunTurn;
  prompt: FlowNode;
  cells: FlowCell[];
  end: FlowNode;
  nodes: Map<string, FlowNode>;
  steps: Map<string, RunStep>;
}

export interface BuildOptions {
  // Collapsed runs the user opened (their `grp:` ids).
  expanded?: ReadonlySet<string>;
  now?: number;
  collapseMin?: number;
}

export const DEFAULT_COLLAPSE_MIN = 4;

export function formatSpan(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 100) return '0.1 s';
  if (ms < 10_000) return `${(Math.round(ms / 100) / 10).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60)
    return seconds % 60 === 0 ? `${minutes} min` : `${minutes} min ${seconds % 60} s`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
}

/** "0:12" or "1:05:30": a time since the start of the turn, for the scrubber */
export function formatOffset(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const OUTCOME_END: Readonly<Record<RunOutcome, { title: string; status: FlowStatus }>> = {
  done: { title: 'Finished', status: 'ok' },
  error: { title: 'Ended with an error', status: 'failed' },
  denied: { title: 'Stopped after a denial', status: 'denied' },
  stopped: { title: 'You stopped it', status: 'neutral' },
  interrupted: { title: 'Cut short', status: 'cut' },
  running: { title: 'Still running', status: 'running' },
};

// The outcome as words, for the history list and the header.
export function outcomeText(outcome: RunOutcome): string {
  return OUTCOME_END[outcome].title;
}

function toolIcon(step: RunStep): FlowIcon {
  if (step.tool === 'TodoWrite') return 'plan';
  switch (step.kind) {
    case 'read':
      return step.tool === 'Grep' || step.tool === 'Glob' ? 'search' : 'read';
    case 'edit':
      return 'edit';
    case 'command':
      return 'command';
    case 'web':
      return 'web';
    case 'subagent':
      return 'helper';
    default:
      return 'other';
  }
}

function toolStatus(step: RunStep, finished: boolean): FlowStatus {
  if (step.denied) return 'denied';
  if (step.blocked !== undefined) return 'blocked';
  if (step.ok === false) return 'failed';
  if (step.helper?.ok === false) return 'failed';
  // Asked, never answered: the tool has not started
  if (step.ask && step.ask.answered === undefined) return finished ? 'cut' : 'waiting';
  const end = stepEnd(step);
  if (end === undefined) return finished ? 'cut' : 'running';
  return 'ok';
}

function factsText(step: RunStep): string {
  const f = step.facts;
  const bits: string[] = [];
  if (f?.tests) bits.push(f.tests === 'passed' ? 'Tests passed' : 'Tests failed');
  if (step.ok === false && f?.exit !== undefined) bits.push(`Exit ${f.exit}`);
  if (step.tool === 'Read' && f?.lines !== undefined) bits.push(plural(f.lines, 'line', 'lines'));
  return bits.join(' · ');
}

function toolDetail(
  step: RunStep,
  status: FlowStatus,
  childCount: number,
  now: number | undefined,
): string {
  const duration = stepDuration(step);
  const span = duration !== undefined ? formatSpan(duration) : '';
  switch (status) {
    case 'denied':
      return 'You denied it';
    case 'blocked':
      return 'Stopped by a guard rule';
    case 'cut':
      return 'Never finished';
    case 'waiting':
      return 'Waiting for your answer';
    case 'running': {
      const since = now !== undefined ? formatSpan(now - (step.began ?? step.at)) : '';
      return since ? `Running · ${since}` : 'Running';
    }
    default:
      break;
  }
  if (step.kind === 'subagent') {
    const inside = childCount > 0 ? plural(childCount, 'step', 'steps') : 'No steps seen';
    return [inside, span].filter(Boolean).join(' · ');
  }
  const facts = factsText(step);
  if (status === 'failed' && step.error && facts === '') return clipLine(step.error, 60);
  return [facts, span].filter(Boolean).join(' · ');
}

const DECISION_WORDS = {
  allow_once: 'You allowed',
  always_allow: 'You always allowed',
  deny: 'You denied',
} as const;

function approvalNode(step: RunStep, finished: boolean, depth: number): FlowNode {
  const ask = step.ask!;
  const waited = stepWait(step);
  const waitText = waited !== undefined ? `waited ${formatSpan(waited)}` : '';
  let title: string;
  let status: FlowStatus;
  let detail: string;
  if (ask.decision === undefined) {
    status = finished ? 'cut' : 'waiting';
    title = `${finished ? 'Asked you' : 'Waiting for you'}: ${step.label}`;
    detail = finished ? 'Never answered' : 'Needs your answer';
  } else if (ask.decision === 'deny') {
    status = 'denied';
    title = `${DECISION_WORDS.deny}: ${step.label}`;
    detail = waitText;
  } else {
    status = 'neutral';
    title = `${DECISION_WORDS[ask.decision]}: ${step.label}`;
    detail = waitText;
  }
  return {
    id: `ask:${step.id}`,
    kind: 'approval',
    stepId: step.id,
    title,
    detail,
    icon: 'ask',
    status,
    at: ask.at,
    ...(ask.answered !== undefined ? { end: ask.answered } : {}),
    depth,
  };
}

function overlapEnd(step: RunStep, finished: boolean, now: number): number {
  if (step.type !== 'tool') return step.at;
  const end = stepEnd(step);
  if (end !== undefined) return end;
  return finished ? step.at : now;
}

// A group's words: "Read 12 files", "Ran 6 commands", "Read 9 files and searched 5 times".
export function groupTitle(steps: readonly RunStep[]): string {
  const first = steps[0];
  if (!first) return 'Several steps';
  const explore = steps.every((s) => s.kind === 'read');
  if (explore) {
    const reads = steps.filter((s) => s.tool === 'Read' || s.tool === 'NotebookRead').length;
    const lists = steps.filter((s) => s.tool === 'LS').length;
    const searches = steps.length - reads - lists;
    // alone each reads as a sentence; mixed they stay short enough for a node ("Read 36 files and 1
    // search").
    if (reads === steps.length) return `Read ${plural(reads, 'file', 'files')}`;
    if (searches === steps.length) return `Searched ${plural(searches, 'time', 'times')}`;
    if (lists === steps.length) return `Listed ${plural(lists, 'folder', 'folders')}`;
    const parts: string[] = [];
    if (reads > 0) parts.push(`Read ${plural(reads, 'file', 'files')}`);
    if (searches > 0) parts.push(plural(searches, 'search', 'searches'));
    if (lists > 0) parts.push(plural(lists, 'listing', 'listings'));
    return parts.length < 3
      ? parts.join(' and ')
      : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  }
  const n = steps.length;
  switch (first.kind) {
    case 'edit':
      return `Edited ${plural(n, 'file', 'files')}`;
    case 'command':
      return `Ran ${plural(n, 'command', 'commands')}`;
    case 'web':
      return first.tool === 'WebFetch'
        ? `Fetched ${plural(n, 'page', 'pages')}`
        : `Searched the web ${plural(n, 'time', 'times')}`;
    default:
      return first.tool === 'TodoWrite'
        ? `Updated the plan ${plural(n, 'time', 'times')}`
        : `Used ${first.tool ?? 'a tool'} ${plural(n, 'time', 'times')}`;
  }
}

/** The key two steps share when they fold into one run, or null when a step never folds */
function collapseKey(step: RunStep): string | null {
  if (step.type !== 'tool' || step.kind === 'subagent') return null;
  if (step.ask !== undefined || step.denied || step.blocked !== undefined) return null;
  if (step.ok !== true) return null;
  if (step.kind === 'read') return 'explore';
  return step.tool ?? null;
}

interface Ctx {
  turn: RunTurn;
  finished: boolean;
  now: number;
  expanded: ReadonlySet<string>;
  collapseMin: number;
  children: Map<string, RunStep[]>;
  nodes: Map<string, FlowNode>;
  steps: Map<string, RunStep>;
  finalId: string | null;
  seen: Set<string>;
  inside: Map<string, number>;
}

function stepsInside(ctx: Ctx, id: string, guard = 0): number {
  const known = ctx.inside.get(id);
  if (known !== undefined) return known;
  const kids = ctx.children.get(id) ?? [];
  const count =
    guard > 40 ? kids.length : kids.reduce((n, k) => n + 1 + stepsInside(ctx, k.id, guard + 1), 0);
  ctx.inside.set(id, count);
  return count;
}

function stepNode(ctx: Ctx, step: RunStep, depth: number): FlowNode {
  const childCount = stepsInside(ctx, step.id);
  let node: FlowNode;
  if (step.type === 'message') {
    const final = step.id === ctx.finalId;
    node = {
      id: step.id,
      kind: 'message',
      stepId: step.id,
      title: final ? 'Final reply' : 'Reply',
      detail: step.label,
      icon: 'message',
      status: 'neutral',
      at: step.at,
      depth,
      ...(final ? { final: true } : {}),
    };
  } else if (step.type === 'mark') {
    node = {
      id: step.id,
      kind: 'mark',
      stepId: step.id,
      title: step.label,
      detail: '',
      icon:
        step.mark === 'error'
          ? 'error'
          : step.mark === 'compaction'
            ? 'compaction'
            : step.mark === 'limit'
              ? 'limit'
              : step.mark === 'instructions'
                ? 'instructions'
                : 'note',
      status: step.mark === 'error' || step.mark === 'limit' ? 'failed' : 'neutral',
      at: step.at,
      depth,
    };
  } else {
    const status = toolStatus(step, ctx.finished);
    const end = stepEnd(step);
    node = {
      id: step.id,
      kind: step.kind === 'subagent' ? 'helper' : 'tool',
      stepId: step.id,
      title: step.label,
      detail: toolDetail(step, status, childCount, ctx.finished ? undefined : ctx.now),
      icon: toolIcon(step),
      status,
      at: step.began ?? step.at,
      ...(end !== undefined ? { end } : {}),
      depth,
    };
  }
  ctx.nodes.set(node.id, node);
  return node;
}

function entryFor(ctx: Ctx, step: RunStep, depth: number): FlowEntry {
  const chain: FlowNode[] = [];
  if (step.ask) {
    const ask = approvalNode(step, ctx.finished, depth);
    ctx.nodes.set(ask.id, ask);
    chain.push(ask);
  }
  // A denied request never ran: the approval node says it all
  if (!step.denied) chain.push(stepNode(ctx, step, depth));
  const entry: FlowEntry = { chain };
  const kids = ctx.children.get(step.id);
  if (kids && kids.length > 0 && !ctx.seen.has(step.id)) {
    ctx.seen.add(step.id);
    const lane = buildLane(ctx, kids, depth + 1);
    if (lane.length > 0) entry.lane = lane;
  }
  return entry;
}

function buildLane(ctx: Ctx, steps: readonly RunStep[], depth: number): FlowCell[] {
  const sorted = steps
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.at - b.s.at || a.i - b.i)
    .map((x) => x.s);

  // Steps that overlap in time are one cell (stacked): tool calls the agent made at once
  const clusters: RunStep[][] = [];
  let current: RunStep[] = [];
  let currentEnd = Number.NEGATIVE_INFINITY;
  for (const step of sorted) {
    if (current.length > 0 && step.at < currentEnd) {
      current.push(step);
      currentEnd = Math.max(currentEnd, overlapEnd(step, ctx.finished, ctx.now));
    } else {
      if (current.length > 0) clusters.push(current);
      current = [step];
      currentEnd = overlapEnd(step, ctx.finished, ctx.now);
    }
  }
  if (current.length > 0) clusters.push(current);

  const cells: FlowCell[] = clusters.map((cluster) => cluster.map((s) => entryFor(ctx, s, depth)));
  return collapseRuns(ctx, cells, depth);
}

function plainStep(ctx: Ctx, entry: FlowEntry): RunStep | null {
  if (entry.chain.length !== 1 || entry.lane) return null;
  const node = entry.chain[0]!;
  if (node.kind !== 'tool' || node.stepId === undefined) return null;
  const step = ctx.steps.get(node.stepId);
  return step && collapseKey(step) !== null ? step : null;
}

function groupEntry(ctx: Ctx, members: readonly RunStep[], depth: number): FlowEntry {
  const first = members[0]!;
  const last = members[members.length - 1]!;
  const end = Math.max(...members.map((s) => stepEnd(s) ?? s.at));
  const total = members.reduce((sum, s) => sum + (stepDuration(s) ?? 0), 0);
  const failedInside = members.filter(stepFailed).length;
  const node: FlowNode = {
    id: `grp:${first.id}`,
    kind: 'group',
    members: members.map((s) => s.id),
    title: groupTitle(members),
    detail: [plural(members.length, 'step', 'steps'), formatSpan(total)]
      .filter(Boolean)
      .join(' · '),
    icon: 'group',
    status: failedInside > 0 ? 'failed' : 'ok',
    at: first.began ?? first.at,
    end: Math.max(end, last.at),
    depth,
  };
  ctx.nodes.set(node.id, node);
  return { chain: [node] };
}

function collapseRuns(ctx: Ctx, cells: FlowCell[], depth: number): FlowCell[] {
  const min = ctx.collapseMin;
  const out: FlowCell[] = [];

  const flush = (run: { cell: FlowCell; steps: RunStep[] }[]): void => {
    if (run.length === 0) return;
    const members = run.flatMap((r) => r.steps);
    if (members.length < min) {
      for (const r of run) out.push(r.cell);
      return;
    }
    const group = groupEntry(ctx, members, depth);
    out.push([group]);
    if (ctx.expanded.has(group.chain[0]!.id)) {
      // Opened by the user: the header stays and the members follow it
      for (const r of run) out.push(r.cell);
    } else {
      for (const m of members) ctx.nodes.delete(m.id);
    }
  };

  let run: { cell: FlowCell; steps: RunStep[] }[] = [];
  let key: string | null = null;
  for (const cell of cells) {
    const plain = cell.map((entry) => plainStep(ctx, entry));
    const allPlain = plain.every((s): s is RunStep => s !== null);
    const cellKey = allPlain ? collapseKey(plain[0]!) : null;
    const sameKey = allPlain && plain.every((s) => collapseKey(s!) === cellKey);
    if (sameKey && cellKey !== null && cellKey === key) {
      run.push({ cell, steps: plain as RunStep[] });
      continue;
    }
    flush(run);
    run = [];
    key = null;
    if (sameKey && cellKey !== null) {
      run = [{ cell, steps: plain as RunStep[] }];
      key = cellKey;
    } else {
      out.push(cell);
    }
  }
  flush(run);
  return out;
}

export function buildRunFlow(turn: RunTurn, options: BuildOptions = {}): RunFlow {
  const finished = turn.outcome !== 'running';
  const now = options.now ?? lastActivity(turn);
  const steps = new Map<string, RunStep>();
  for (const s of turn.steps) steps.set(s.id, s);

  const children = new Map<string, RunStep[]>();
  const top: RunStep[] = [];
  const hangsInACycle = (s: RunStep): boolean => {
    let at: RunStep | undefined = s;
    for (let hops = 0; at?.parent !== undefined && hops < 60; hops++) {
      at = steps.get(at.parent);
      if (at === s) return true;
    }
    return false;
  };
  for (const s of turn.steps) {
    const parent =
      s.parent !== undefined && s.parent !== s.id && !hangsInACycle(s)
        ? steps.get(s.parent)
        : undefined;
    if (parent) {
      const list = children.get(parent.id) ?? [];
      list.push(s);
      children.set(parent.id, list);
    } else {
      top.push(s);
    }
  }

  // the last top-level reply of a finished turn is "the final message".
  let finalId: string | null = null;
  if (finished) {
    for (let i = top.length - 1; i >= 0; i--) {
      if (top[i]!.type === 'message') {
        finalId = top[i]!.id;
        break;
      }
    }
  }

  const ctx: Ctx = {
    turn,
    finished,
    now,
    expanded: options.expanded ?? new Set(),
    collapseMin: Math.max(2, options.collapseMin ?? DEFAULT_COLLAPSE_MIN),
    children,
    nodes: new Map(),
    steps,
    finalId,
    seen: new Set(),
    inside: new Map(),
  };

  const prompt: FlowNode = {
    id: 'prompt',
    kind: 'prompt',
    title: turn.title,
    detail: '',
    icon: 'prompt',
    status: 'neutral',
    at: turn.startedAt,
    depth: 0,
  };
  ctx.nodes.set(prompt.id, prompt);

  const cells = buildLane(ctx, top, 0);

  const endInfo = OUTCOME_END[turn.outcome];
  const endAt = turn.endedAt ?? (finished ? lastActivity(turn) : now);
  const toolCount = turn.steps.filter((s) => s.type === 'tool').length;
  const end: FlowNode = {
    id: 'end',
    kind: 'end',
    title: endInfo.title,
    detail: [formatSpan(endAt - turn.startedAt), plural(toolCount, 'step', 'steps')]
      .filter(Boolean)
      .join(' · '),
    icon: 'end',
    status: endInfo.status,
    at: endAt,
    depth: 0,
  };
  ctx.nodes.set(end.id, end);

  return { turn, prompt, cells, end, nodes: ctx.nodes, steps };
}

// every node in drawing order: the prompt, each lane depth first, the end.
export function flowNodes(flow: RunFlow): FlowNode[] {
  const out: FlowNode[] = [flow.prompt];
  const walk = (cells: readonly FlowCell[]): void => {
    for (const cell of cells) {
      for (const entry of cell) {
        out.push(...entry.chain);
        if (entry.lane) walk(entry.lane);
      }
    }
  };
  walk(flow.cells);
  out.push(flow.end);
  return out;
}

export function flowInOrder(flow: RunFlow): FlowNode[] {
  const all = flowNodes(flow);
  const first = all[0];
  const last = all[all.length - 1];
  const middle = all
    .slice(1, -1)
    .map((n, i) => ({ n, i }))
    .sort((a, b) => a.n.at - b.n.at || a.i - b.i)
    .map((x) => x.n);
  return first && last ? [first, ...middle, last] : all;
}

// The steps a group node folded, in order.
export function groupSteps(flow: RunFlow, node: FlowNode): RunStep[] {
  return (node.members ?? [])
    .map((id) => flow.steps.get(id))
    .filter((s): s is RunStep => s !== undefined);
}

export function helperOf(flow: RunFlow, step: RunStep): RunStep | undefined {
  return step.parent !== undefined ? flow.steps.get(step.parent) : undefined;
}
