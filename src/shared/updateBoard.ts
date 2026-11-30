// The update board (Dashboard, "Updates")

import type { AgentState, PendingApproval } from './agent';
import { approvalSummary, compactTokens as compact } from './monitor';
import { roomOfAgent, type Room } from './rooms';
import type { ReviewItem } from './review';
import type { RunExtras, TurnSummary } from './runRecord';
import { searchTerms } from './runSearch';
import { shortModel } from './sessionMonitor';
import { tokenFresh, tokenTotal } from './tokenStats';

export type UpdateKind = 'needs' | 'started' | 'done' | 'failed' | 'stopped' | 'review';

/** What a screen reader says for a line's icon (colour is never alone) */
export const UPDATE_KIND_LABEL: Readonly<Record<UpdateKind, string>> = {
  needs: 'Needs you',
  started: 'Started',
  done: 'Finished',
  failed: 'Failed',
  stopped: 'Stopped',
  review: 'Review',
};

// The kind filter's chips, in order.
export const UPDATE_KIND_FILTERS: readonly { id: UpdateKind; label: string }[] = [
  { id: 'needs', label: 'Needs you' },
  { id: 'started', label: 'Started' },
  { id: 'done', label: 'Finished' },
  { id: 'failed', label: 'Failed' },
  { id: 'stopped', label: 'Stopped' },
  { id: 'review', label: 'Reviews' },
];

/** At most this many lines are shown (the newest). The history itself keeps 400 turns. */
export const UPDATE_LINE_CAP = 300;

export const TITLE_MAX = 64;
const DETAIL_MAX = 44;

export type UpdateTarget =
  | { kind: 'run'; agentId: string; turnId: string }
  | { kind: 'review'; reviewId: string }
  | { kind: 'chat'; agentId: string };

export interface UpdateLine {
  key: string;
  kind: UpdateKind;
  agentId: string;
  agentName: string;
  color: string | null;
  terminal: boolean;
  groupId: string;
  text: string;
  facts: string[];
  /** When it happened (a running turn: when it started; an approval: when it began to wait) */
  at: number;
  durationMs: number | null;
  running: boolean;
  /** A request that is waiting: since when */
  waitingSince: number | null;
  target: UpdateTarget;
  title: string;
  reply: string | null;
  // "12k tokens · 3k new · opus 4.5", or null when the turn did not report any.
  tokens: string | null;
  search: string;
}

const clean = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Cut a line at `max` characters, with an ellipsis */
export function clipText(text: string, max: number): string {
  const flat = clean(text);
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

export const filesFact = (n: number): string => `${n} ${n === 1 ? 'file' : 'files'}`;

// A test command as it reads in a line: the test file when the command names one, else the command,
// cut short
export function testTarget(command: string | undefined): string | undefined {
  if (!command) return undefined;
  const file =
    /[\w./\\-]+\.(?:test|spec)\.[cm]?[jt]sx?\b|[\w./\\-]*test_\w+\.py\b|[\w./\\-]+_test\.(?:go|py|rb)\b/i.exec(
      command,
    )?.[0];
  if (file) return clipText(file.replace(/\\/g, '/').split('/').at(-1) ?? file, DETAIL_MAX);
  return clipText(command, DETAIL_MAX);
}

export function usageLine(extra: RunExtras | undefined): string | null {
  const usage = extra?.usage;
  if (!usage) return null;
  const total = tokenTotal(usage);
  if (total <= 0) return null;
  const model = extra?.model ? ` · ${shortModel(extra.model)}` : '';
  return `${compact(total)} tokens · ${compact(tokenFresh(usage))} new${model}`;
}

// What the agent is called and looks like, as far as the caller knows.
export interface WhoInfo {
  name: string;
  color: string | null;
  groupId: string;
}

// The group id of a row whose agent is gone (a terminal session that ended).
export function fallbackGroup(
  row: { roomId: string | null; terminal: boolean },
  rooms: readonly Pick<Room, 'id'>[],
): string {
  if (row.roomId !== null && rooms.some((r) => r.id === row.roomId)) return row.roomId;
  return row.terminal ? 'sessions' : 'other';
}

function searchText(parts: readonly (string | undefined)[]): string {
  return parts
    .filter((p): p is string => p !== undefined && p !== '')
    .join('\n')
    .toLowerCase()
    .replace(/\\/g, '/');
}

export function turnLine(
  row: TurnSummary,
  who: WhoInfo,
  options: { pendingReview?: boolean } = {},
): UpdateLine {
  const extra = row.extra;
  const title = clipText(row.title, TITLE_MAX);
  const tests = extra?.tests;
  const facts: string[] = [];
  let kind: UpdateKind;
  let text: string;

  const addFiles = (): void => {
    if (row.fileCount > 0) facts.push(filesFact(row.fileCount));
  };

  switch (row.outcome) {
    case 'running':
      kind = 'started';
      text = `Started: ${title}`;
      break;
    case 'done':
    case 'error':
      if (tests?.last === 'failed') {
        // the tests are the news, whether or not the turn went on to say it is done
        kind = 'failed';
        text = `Tests failed${tests.failedTests !== undefined ? ` (${tests.failedTests})` : ''}`;
        const target = testTarget(tests.command);
        if (target) facts.push(target);
        addFiles();
      } else if (row.outcome === 'error') {
        kind = 'failed';
        text = `Failed: ${title}`;
        if (extra?.error) facts.push(clipText(extra.error, DETAIL_MAX));
      } else {
        kind = 'done';
        text = title;
        addFiles();
        if (tests?.last === 'passed') facts.push('tests passed');
        if (options.pendingReview) facts.push('review waiting');
      }
      break;
    case 'interrupted':
      kind = 'failed';
      text = `Interrupted: ${title}`;
      facts.push('the app closed first');
      break;
    case 'denied':
      kind = 'stopped';
      text = `Stopped after a denial: ${title}`;
      break;
    default:
      kind = 'stopped';
      text = `Stopped: ${title}`;
      break;
  }

  const finished = row.outcome !== 'running';
  const at = finished ? (row.endedAt ?? row.startedAt + row.durationMs) : row.startedAt;
  return {
    key: `turn:${row.agentId}:${row.turnId}`,
    kind,
    agentId: row.agentId,
    agentName: who.name,
    color: who.color,
    terminal: row.terminal,
    groupId: who.groupId,
    text,
    facts,
    at,
    durationMs: finished ? row.durationMs : null,
    running: !finished,
    waitingSince: null,
    target: { kind: 'run', agentId: row.agentId, turnId: row.turnId },
    title,
    reply: extra?.reply ?? null,
    tokens: usageLine(extra),
    search: searchText([who.name, text, row.title, ...facts, ...row.files]),
  };
}

const REVIEW_VERB = (review: ReviewItem): string => {
  switch (review.status) {
    case 'accepted':
      return review.mergedSha
        ? 'Review merged'
        : review.commitSha
          ? 'Review committed'
          : 'Review accepted';
    case 'sent_back':
      return 'Review sent back';
    case 'discarded':
      return 'Review discarded';
    default:
      return 'Review waiting';
  }
};

export function reviewLine(review: ReviewItem, who: WhoInfo, terminal: boolean): UpdateLine {
  const verb = REVIEW_VERB(review);
  const facts = [filesFact(review.files.length)];
  return {
    key: `review:${review.id}`,
    kind: 'review',
    agentId: review.agentId,
    agentName: who.name,
    color: who.color,
    terminal,
    groupId: who.groupId,
    text: verb,
    facts,
    at: review.resolvedAt ?? review.createdAt,
    durationMs: null,
    running: false,
    waitingSince: null,
    target: { kind: 'review', reviewId: review.id },
    title: clipText(review.title, TITLE_MAX),
    reply: null,
    tokens: null,
    search: searchText([who.name, verb, review.title, ...review.files]),
  };
}

export function needsLine(
  approval: PendingApproval,
  who: WhoInfo,
  agentId: string,
  terminal: boolean,
): UpdateLine {
  const text = `Needs you: ${clipText(approvalSummary(approval), 60)}?`;
  return {
    key: `need:${approval.requestId}`,
    kind: 'needs',
    agentId,
    agentName: who.name,
    color: who.color,
    terminal,
    groupId: who.groupId,
    text,
    facts: approval.dangerReason ? [clipText(approval.dangerReason, DETAIL_MAX)] : [],
    at: approval.ts,
    durationMs: null,
    running: false,
    waitingSince: approval.ts,
    target: { kind: 'chat', agentId },
    title: '',
    reply: null,
    tokens: null,
    search: searchText([who.name, text, approval.target]),
  };
}

export type BoardAgent = Pick<AgentState, 'config' | 'pendingApprovals'>;

export interface UpdateInputs {
  turns: readonly TurnSummary[];
  reviews: readonly ReviewItem[];
  agents: readonly BoardAgent[];
  rooms: readonly Room[];
}

export function groupResolver(
  agents: readonly Pick<BoardAgent, 'config'>[],
  rooms: readonly Room[],
): (agentId: string, fallback: { roomId: string | null; terminal: boolean }) => string {
  const byId = new Map(agents.map((a) => [a.config.id, a]));
  return (agentId, fallback) => {
    const agent = byId.get(agentId);
    if (agent) {
      const terminal = agent.config.adapter === 'external';
      return roomOfAgent(agent, rooms) ?? (terminal ? 'sessions' : 'other');
    }
    return fallbackGroup(fallback, rooms);
  };
}

export function buildUpdateLines(inputs: UpdateInputs): UpdateLine[] {
  const byId = new Map(inputs.agents.map((a) => [a.config.id, a]));
  const groupOf = groupResolver(inputs.agents, inputs.rooms);
  const whoOf = (
    agentId: string,
    fallback: { name: string; roomId: string | null; terminal: boolean },
  ): WhoInfo => {
    const agent = byId.get(agentId);
    return {
      name: agent ? agent.config.name : fallback.name,
      color: agent ? agent.config.color : null,
      groupId: groupOf(agentId, fallback),
    };
  };

  const pending = new Set(
    inputs.reviews.filter((r) => r.status === 'pending').map((r) => `${r.agentId}:${r.turnId}`),
  );
  const out: UpdateLine[] = [];
  for (const row of inputs.turns) {
    out.push(
      turnLine(
        row,
        whoOf(row.agentId, { name: row.agentName, roomId: row.roomId, terminal: row.terminal }),
        {
          pendingReview: pending.has(`${row.agentId}:${row.turnId}`),
        },
      ),
    );
  }
  for (const review of inputs.reviews) {
    if (review.status === 'pending') continue;
    const agent = byId.get(review.agentId);
    if (!agent) continue; // its agent is gone: the review desk drops it too
    out.push(
      reviewLine(
        review,
        whoOf(review.agentId, { name: '', roomId: null, terminal: false }),
        agent.config.adapter === 'external',
      ),
    );
  }
  out.sort(newestFirst);
  const capped = out.slice(0, UPDATE_LINE_CAP);

  const needs: UpdateLine[] = [];
  for (const agent of inputs.agents) {
    const terminal = agent.config.adapter === 'external';
    const who = whoOf(agent.config.id, { name: agent.config.name, roomId: null, terminal });
    for (const approval of agent.pendingApprovals) {
      needs.push(needsLine(approval, who, agent.config.id, terminal));
    }
  }
  // oldest first, like "Needs you" on the Agents tab
  needs.sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : 1));
  return [...needs, ...capped];
}

function newestFirst(a: UpdateLine, b: UpdateLine): number {
  return b.at - a.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

export interface UpdateFilter {
  agentId: string | null;
  // A group id: a room id, "sessions" or "other".
  groupId: string | null;
  kinds: ReadonlySet<UpdateKind> | null;
  /** Words that must ALL appear (in the agent's name, the words of the line, the files) */
  text: string;
}

export const NO_FILTER: UpdateFilter = { agentId: null, groupId: null, kinds: null, text: '' };

export function isFiltered(filter: UpdateFilter): boolean {
  return (
    filter.agentId !== null ||
    filter.groupId !== null ||
    (filter.kinds !== null && filter.kinds.size > 0) ||
    searchTerms(filter.text).length > 0
  );
}

export function filterUpdates(lines: readonly UpdateLine[], filter: UpdateFilter): UpdateLine[] {
  const terms = searchTerms(filter.text);
  const kinds = filter.kinds !== null && filter.kinds.size > 0 ? filter.kinds : null;
  return lines.filter((line) => {
    if (filter.agentId !== null && line.agentId !== filter.agentId) return false;
    if (filter.groupId !== null && line.groupId !== filter.groupId) return false;
    if (kinds !== null && !kinds.has(line.kind)) return false;
    return terms.every((t) => line.search.includes(t));
  });
}

export interface UpdateGroup {
  id: string;
  name: string;
  kind: 'needs' | 'room' | 'sessions' | 'other';
  lines: UpdateLine[];
}

export const NEEDS_GROUP = 'needs';

export function groupUpdates(
  lines: readonly UpdateLine[],
  rooms: readonly Pick<Room, 'id' | 'name' | 'sort'>[],
): UpdateGroup[] {
  const needs: UpdateLine[] = [];
  const by = new Map<string, UpdateLine[]>();
  for (const line of lines) {
    if (line.kind === 'needs') {
      needs.push(line);
      continue;
    }
    const list = by.get(line.groupId);
    if (list) list.push(line);
    else by.set(line.groupId, [line]);
  }
  const groups: UpdateGroup[] = [];
  if (needs.length > 0)
    groups.push({ id: NEEDS_GROUP, name: 'Needs you', kind: 'needs', lines: needs });
  for (const room of [...rooms].sort((a, b) => a.sort - b.sort)) {
    const list = by.get(room.id);
    if (list) groups.push({ id: room.id, name: room.name, kind: 'room', lines: list });
  }
  const sessions = by.get('sessions');
  if (sessions)
    groups.push({ id: 'sessions', name: 'Terminal sessions', kind: 'sessions', lines: sessions });
  const other = by.get('other');
  if (other) groups.push({ id: 'other', name: 'Other', kind: 'other', lines: other });
  return groups;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const two = (n: number): string => String(n).padStart(2, '0');

function startOfLocalDay(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function clockText(ts: number, now: number): string {
  const d = new Date(ts);
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const days = Math.round((startOfLocalDay(now) - startOfLocalDay(ts)) / 86_400_000);
  if (days <= 0) return time;
  if (days === 1) return `Yesterday ${time}`;
  if (days < 7) return `${DAY_NAMES[d.getDay()]} ${time}`;
  return `${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`;
}

export function durationText(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 1) return '<1s';
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 10) return total % 60 === 0 ? `${minutes}m` : `${minutes}m ${two(total % 60)}s`;
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${two(minutes % 60)}m`;
  return `${Math.floor(hours / 24)}d`;
}

// The whole line as one string, for the screen reader and the tests
export function lineLabel(line: UpdateLine): string {
  return [
    `${line.agentName}, ${UPDATE_KIND_LABEL[line.kind].toLowerCase()}: ${line.text}`,
    ...line.facts,
  ].join(', ');
}

export const HEADER_H = 32;
export const LINE_H = 34;
/** what an opened line adds (a fixed height, so a long list can be windowed without measuring) */
export const EXPAND_H = 62;

export type BoardItem =
  | { type: 'header'; key: string; group: UpdateGroup; y: number; h: number }
  | { type: 'line'; key: string; line: UpdateLine; y: number; h: number; open: boolean };

export interface BoardLayout {
  items: BoardItem[];
  height: number;
}

// Stack the groups: a header, then a row for each line (taller when opened).
export function layoutBoard(
  groups: readonly UpdateGroup[],
  opened: ReadonlySet<string>,
): BoardLayout {
  const items: BoardItem[] = [];
  let y = 0;
  for (const group of groups) {
    items.push({ type: 'header', key: `group:${group.id}`, group, y, h: HEADER_H });
    y += HEADER_H;
    for (const line of group.lines) {
      const open = opened.has(line.key);
      const h = LINE_H + (open ? EXPAND_H : 0);
      items.push({ type: 'line', key: line.key, line, y, h, open });
      y += h;
    }
  }
  return { items, height: y };
}

// The items that touch the window [top, top + height), with `overscan` pixels more on both sides.
export function visibleItems(
  layout: BoardLayout,
  top: number,
  height: number,
  overscan = 240,
): BoardItem[] {
  const from = top - overscan;
  const to = top + height + overscan;
  const { items } = layout;
  // binary search for the first item that ends after `from`
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const item = items[mid]!;
    if (item.y + item.h <= from) lo = mid + 1;
    else hi = mid;
  }
  const out: BoardItem[] = [];
  for (let i = lo; i < items.length; i++) {
    const item = items[i]!;
    if (item.y >= to) break;
    out.push(item);
  }
  return out;
}

export function keepPosition(prev: BoardLayout, next: BoardLayout, top: number): number {
  if (top <= 6) return 0;
  const later = new Map(next.items.map((item) => [item.key, item]));
  for (const item of prev.items) {
    if (item.y + item.h <= top) continue;
    const found = later.get(item.key);
    if (!found) continue;
    if (item.type === 'line' && found.type === 'line') {
      // a line that changed kind or time is on its way somewhere else
      if (item.line.kind !== found.line.kind || item.line.at !== found.line.at) continue;
    }
    return Math.max(0, found.y + (top - item.y));
  }
  return Math.max(0, Math.min(top, next.height));
}

export function lineItems(layout: BoardLayout): Extract<BoardItem, { type: 'line' }>[] {
  return layout.items.filter((i): i is Extract<BoardItem, { type: 'line' }> => i.type === 'line');
}

// The last `count` lines of one agent's turns, newest first (the buddy's hover card).
export function recentForAgent(
  turns: readonly TurnSummary[],
  who: WhoInfo,
  agentId: string,
  count = 3,
): UpdateLine[] {
  return turns
    .filter((t) => t.agentId === agentId)
    .map((t) => turnLine(t, who))
    .sort(newestFirst)
    .slice(0, count);
}
