// How the Deliverables list is narrowed, searched, ordered and grouped.

import { KIND_LABEL, type DeliverableItem, type DeliverableKind } from './types';

export const DATE_RANGES = ['all', 'today', 'week', 'month'] as const;
export type DateRange = (typeof DATE_RANGES)[number];

export const DATE_LABEL: Readonly<Record<DateRange, string>> = {
  all: 'Any time',
  today: 'Today',
  week: 'Last 7 days',
  month: 'Last 30 days',
};

export interface DeliverableQuery {
  text?: string;
  /** A project (room) id; null = every project */
  roomId?: string | null;
  agentId?: string | null;
  kind?: DeliverableKind | 'all';
  range?: DateRange;
  unseenOnly?: boolean;
  pinnedOnly?: boolean;
  showHidden?: boolean;
}

export const DEFAULT_QUERY: Readonly<DeliverableQuery> = {
  text: '',
  roomId: null,
  agentId: null,
  kind: 'all',
  range: 'all',
  unseenOnly: false,
  pinnedOnly: false,
  showHidden: false,
};

const DAY = 24 * 60 * 60 * 1000;

/** The first moment of the local day that contains `ts` */
export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function rangeStart(range: DateRange, now: number): number {
  switch (range) {
    case 'today':
      return startOfDay(now);
    case 'week':
      return startOfDay(now) - 6 * DAY;
    case 'month':
      return startOfDay(now) - 29 * DAY;
    default:
      return 0;
  }
}

// The lower-case text the search looks through.
export function searchTextOf(item: DeliverableItem): string {
  return [
    item.title,
    item.name,
    item.relPath,
    item.agentName,
    item.project,
    item.prompt,
    item.excerpt,
    item.engine,
  ]
    .join('\n')
    .toLowerCase();
}

export function sortDeliverables(
  items: readonly DeliverableItem[],
  pinnedFirst = true,
): DeliverableItem[] {
  return [...items].sort((a, b) => {
    if (pinnedFirst && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.updatedAt !== b.updatedAt) return b.updatedAt - a.updatedAt;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export function filterDeliverables(
  items: readonly DeliverableItem[],
  query: DeliverableQuery,
  now: number,
): DeliverableItem[] {
  const q = { ...DEFAULT_QUERY, ...query };
  const words = (q.text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const since = rangeStart(q.range ?? 'all', now);
  return items.filter((item) => {
    if (item.hidden && !q.showHidden) return false;
    if (q.roomId && item.roomId !== q.roomId) return false;
    if (q.agentId && item.agentId !== q.agentId) return false;
    if (q.kind && q.kind !== 'all' && item.kind !== q.kind) return false;
    if (since > 0 && item.updatedAt < since) return false;
    if (q.unseenOnly && !item.unseen) return false;
    if (q.pinnedOnly && !item.pinned) return false;
    if (words.length > 0) {
      const hay = searchTextOf(item);
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

export interface Facet {
  id: string;
  label: string;
  count: number;
}

/** What the filter menus offer, with counts, from the items that are not hidden */
export function facetsOf(items: readonly DeliverableItem[]): {
  projects: Facet[];
  agents: Facet[];
  kinds: Facet[];
} {
  const projects = new Map<string, Facet>();
  const agents = new Map<string, Facet>();
  const kinds = new Map<string, Facet>();
  for (const item of items) {
    if (item.hidden) continue;
    if (item.roomId) {
      const p = projects.get(item.roomId) ?? { id: item.roomId, label: item.project, count: 0 };
      p.count += 1;
      projects.set(item.roomId, p);
    }
    const a = agents.get(item.agentId) ?? { id: item.agentId, label: item.agentName, count: 0 };
    a.count += 1;
    agents.set(item.agentId, a);
    const k = kinds.get(item.kind) ?? { id: item.kind, label: KIND_LABEL[item.kind], count: 0 };
    k.count += 1;
    kinds.set(item.kind, k);
  }
  const byLabel = (x: Facet, y: Facet): number => x.label.localeCompare(y.label);
  const order = Object.keys(KIND_LABEL);
  return {
    projects: [...projects.values()].sort(byLabel),
    agents: [...agents.values()].sort(byLabel),
    kinds: [...kinds.values()].sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id)),
  };
}

export interface DayGroup {
  label: string;
  items: DeliverableItem[];
}

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function dayLabel(ts: number, now: number): string {
  const day = startOfDay(ts);
  const today = startOfDay(now);
  if (day === today) return 'Today';
  if (day === startOfDay(today - 1)) return 'Yesterday';
  const d = new Date(ts);
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${WEEKDAY[d.getDay()]} ${d.getDate()} ${MONTH[d.getMonth()]}${year}`;
}

export function groupByDay(items: readonly DeliverableItem[], now: number): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const item of items) {
    const label = dayLabel(item.updatedAt, now);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

export function unseenCount(items: readonly DeliverableItem[]): number {
  let n = 0;
  for (const item of items) if (item.unseen && !item.hidden) n += 1;
  return n;
}

export function unseenByAgent(items: readonly DeliverableItem[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const item of items) {
    if (!item.unseen || item.hidden) continue;
    out.set(item.agentId, (out.get(item.agentId) ?? 0) + 1);
  }
  return out;
}

export function isFiltered(query: DeliverableQuery): boolean {
  const q = { ...DEFAULT_QUERY, ...query };
  return (
    (q.text ?? '').trim() !== '' ||
    !!q.roomId ||
    !!q.agentId ||
    (q.kind ?? 'all') !== 'all' ||
    (q.range ?? 'all') !== 'all' ||
    !!q.unseenOnly ||
    !!q.pinnedOnly
  );
}
