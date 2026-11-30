import type { VisualState } from '@shared/agent';
import { approvalQuestionText } from '@shared/approvalText';
import type { PendingApproval } from '@shared/agent';
import type { ActivityKind } from '@shared/home/activities';
import { outLabel, type OutPlace } from '@shared/home/whoIsHome';

export type BoardStatus = 'waiting' | 'error' | 'finished' | 'working' | 'idle';

export interface BoardPlace {
  level: number;
  x: number;
  z: number;
  roomName: string;
  roomKind: string;
  spot: {
    kind: 'work' | 'station' | 'sleep' | 'sofa' | null;
    itemName: string | null;
    itemCategory: string | null;
    activity: ActivityKind | null;
  };
  walking: boolean;
}

export interface BoardAgentInput {
  id: string;
  name: string;
  color: string;
  visual: VisualState;
  /** The short text over the head ("Editing src/app.ts") */
  label: string;
  taskTitle: string;
  approval: Pick<
    PendingApproval,
    'requestId' | 'tool' | 'kind' | 'target' | 'dangerReason' | 'ts'
  > | null;
  since: number | null;
  place: BoardPlace | null;
  out?: OutPlace | null;
}

export interface BoardRequest {
  requestId: string;
  question: string;
  /** The exact command or file, as the approval card shows it */
  target: string;
  danger: string | null;
}

export interface BoardRow {
  id: string;
  name: string;
  color: string;
  status: BoardStatus;
  headline: string;
  since: string;
  // "Basement, pool table", "Home office", "" when unknown.
  where: string;
  level: number | null;
  out: OutPlace | null;
  request: BoardRequest | null;
  /** For sorting and tests: how long it has waited (ms), or null */
  waitMs: number | null;
}

const ORDER: Record<BoardStatus, number> = {
  waiting: 0,
  error: 1,
  finished: 2,
  working: 3,
  idle: 4,
};
/** A finish counts as "recent" for this long; after that the agent reads as idle */
export const RECENT_FINISH_MS = 15 * 60 * 1000;

export function statusOf(visual: VisualState, hasApproval: boolean): BoardStatus {
  if (hasApproval || visual === 'needs_approval') return 'waiting';
  if (visual === 'error' || visual === 'blocked') return 'error';
  if (visual === 'done') return 'finished';
  if (visual === 'idle') return 'idle';
  return 'working';
}

export function formatWait(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s >= 3600) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function formatAgo(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return 'yesterday';
}

export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, Math.max(1, max - 1));
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.55 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

// Shorten to what fits `maxWidth` by a measuring function (the canvas's), ellipsis included.
export function fitText(measure: (s: string) => number, text: string, maxWidth: number): string {
  if (measure(text) <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(`${text.slice(0, mid).trimEnd()}…`) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo <= 0 ? '…' : `${text.slice(0, lo).trimEnd()}…`;
}

function lowerFirst(s: string): string {
  return s === '' ? s : s.charAt(0).toLowerCase() + s.slice(1);
}

export function floorName(level: number): string {
  if (level < 0) return level === -1 ? 'Basement' : `Basement ${-level}`;
  if (level === 0) return 'Ground floor';
  return `Floor ${level}`;
}

const STATION_NOUN: Partial<Record<ActivityKind, string>> = {
  pool: 'pool table',
  pingpong: 'ping-pong table',
  arcade: 'arcade',
  console: 'console',
  reading: 'reading nook',
  basketball: 'hoop',
  garden: 'garden',
  swim: 'pool',
  sunbathe: 'pool deck',
  coffeeChat: 'coffee corner',
  petPlay: 'play corner',
};

export function whereLabel(place: BoardPlace | null): string {
  if (!place) return '';
  const floor = place.level === 0 ? null : floorName(place.level);
  const { spot } = place;
  let part: string;
  if (spot.kind === 'station' && spot.activity) {
    part = STATION_NOUN[spot.activity] ?? (spot.itemName ?? 'activity').toLowerCase();
  } else if (spot.kind === 'sleep') {
    part = 'bed';
  } else if (spot.kind === 'work') {
    if (['office', 'work'].includes(place.roomKind)) part = place.roomName;
    else if (spot.itemCategory === 'table') part = `${place.roomName} table`;
    else if (spot.itemCategory === 'desk') part = `${place.roomName} desk`;
    else part = place.roomName;
  } else if (spot.kind === 'sofa') {
    part = `${place.roomName} sofa`;
  } else {
    part = place.roomName;
  }
  const where = floor ? `${floor}, ${part}` : part;
  return place.walking ? `${where} (on the way)` : where;
}

function whereOf(a: BoardAgentInput, status: BoardStatus): string {
  if (!a.out) return whereLabel(a.place);
  const busy = status === 'waiting' || status === 'working' || status === 'error';
  return busy ? `${outLabel(a.out)} (coming home)` : outLabel(a.out);
}

function headlineOf(a: BoardAgentInput, status: BoardStatus, request: BoardRequest | null): string {
  switch (status) {
    case 'waiting':
      return request ? `waiting for you: ${request.question}` : 'waiting for you';
    case 'error':
      return a.label.trim() !== '' && !/^error$/i.test(a.label)
        ? `ran into a problem: ${lowerFirst(a.label)}`
        : 'ran into a problem';
    case 'finished':
      return a.taskTitle.trim() !== '' ? `finished: ${a.taskTitle.trim()}` : 'finished a task';
    case 'working':
      return a.label.trim() !== '' ? `working: ${lowerFirst(a.label.trim())}` : 'working';
    case 'idle':
      return 'idle';
  }
}

// The rows of the board, sorted: needs you first (longest wait first), errors, recent finishes,
// working, idle.
export function boardRows(agents: readonly BoardAgentInput[], now: number): BoardRow[] {
  const rows = agents.map<BoardRow>((a) => {
    let status = statusOf(a.visual, a.approval !== null);
    // a finish long ago is just an idle agent now
    if (status === 'finished' && a.since !== null && now - a.since > RECENT_FINISH_MS)
      status = 'idle';
    const approval = status === 'waiting' ? a.approval : null;
    const request: BoardRequest | null = approval
      ? {
          requestId: approval.requestId,
          question: approvalQuestionText(approval),
          target: approval.target,
          danger: approval.dangerReason ?? null,
        }
      : null;
    const waitSince = approval ? approval.ts : status === 'waiting' ? a.since : null;
    const waitMs = status === 'waiting' && waitSince !== null ? Math.max(0, now - waitSince) : null;
    const since =
      status === 'waiting'
        ? waitMs !== null
          ? formatWait(waitMs)
          : ''
        : (status === 'finished' || status === 'error') && a.since !== null
          ? formatAgo(now - a.since)
          : '';
    return {
      id: a.id,
      name: a.name,
      color: a.color,
      status,
      headline: headlineOf(a, status, request),
      since,
      where: whereOf(a, status),
      level: a.place?.level ?? null,
      out: a.out ?? null,
      request,
      waitMs,
    };
  });
  const ageOf = (r: BoardRow, m: Map<string, number | null>): number => m.get(r.id) ?? 0;
  const since = new Map(agents.map((a) => [a.id, a.since]));
  return rows.sort((x, y) => {
    if (ORDER[x.status] !== ORDER[y.status]) return ORDER[x.status] - ORDER[y.status];
    // an agent that is out reads after the ones at home of the same kind
    if (!!x.out !== !!y.out) return Number(!!x.out) - Number(!!y.out);
    if (x.status === 'waiting')
      return (y.waitMs ?? 0) - (x.waitMs ?? 0) || x.name.localeCompare(y.name);
    if (x.status === 'finished' || x.status === 'error')
      return ageOf(y, since) - ageOf(x, since) || x.name.localeCompare(y.name); // the most recent first
    return x.name.localeCompare(y.name);
  });
}

export const BOARD_MAX_ROWS = 6;
export function visibleRows(
  rows: readonly BoardRow[],
  max: number = BOARD_MAX_ROWS,
): { shown: BoardRow[]; more: number } {
  return { shown: rows.slice(0, max), more: Math.max(0, rows.length - max) };
}

export function boardFooter(input: {
  beansToday: number;
  finishedSince: number;
  reviewsWaiting: number;
}): string {
  const parts = [`Beans today ${input.beansToday > 0 ? '+' : ''}${input.beansToday}`];
  parts.push(
    input.finishedSince > 0
      ? `${input.finishedSince} finished since you got home`
      : 'Nothing new since you got home',
  );
  if (input.reviewsWaiting > 0)
    parts.push(`${input.reviewsWaiting} review${input.reviewsWaiting === 1 ? '' : 's'} waiting`);
  return parts.join(' · ');
}

export function routeHint(input: {
  name: string;
  where: string;
  fromLevel: number;
  toLevel: number;
  firstConnector: 'stairs' | 'elevator' | null;
}): string {
  if (input.fromLevel === input.toLevel) {
    return input.where !== ''
      ? `${input.name}: follow the line to the ${input.where.toLowerCase()}`
      : `Follow the line to ${input.name}`;
  }
  const how = input.firstConnector === 'elevator' ? 'take the elevator' : 'take the stairs';
  const dest = input.toLevel === 0 ? 'Ground floor' : floorName(input.toLevel);
  return `${dest}, ${how}`;
}
