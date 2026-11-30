import { findRoomForFolder, type Room } from '@shared/rooms';

export const CHATS_LAYOUTS = ['row', 'grid'] as const;
export type ChatsLayout = (typeof CHATS_LAYOUTS)[number];

export interface ChatsPrefs {
  layout: ChatsLayout;
  order: string[];
  /** Pinned tiles come first, in `order` */
  pinned: string[];
  collapsed: string[];
}

export const DEFAULT_CHATS_PREFS: ChatsPrefs = {
  layout: 'row',
  order: [],
  pinned: [],
  collapsed: [],
};

const MAX_IDS = 500;
const stringList = (v: unknown): string[] =>
  Array.isArray(v)
    ? [
        ...new Set(
          v.filter((x): x is string => typeof x === 'string' && x !== '' && x.length < 200),
        ),
      ].slice(0, MAX_IDS)
    : [];

export function parseChatsPrefs(raw: unknown): ChatsPrefs {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    return { ...DEFAULT_CHATS_PREFS };
  const o = raw as Record<string, unknown>;
  return {
    layout: (CHATS_LAYOUTS as readonly unknown[]).includes(o['layout'])
      ? (o['layout'] as ChatsLayout)
      : DEFAULT_CHATS_PREFS.layout,
    order: stringList(o['order']),
    pinned: stringList(o['pinned']),
    collapsed: stringList(o['collapsed']),
  };
}

export function roomOfEntry(
  entry: { roomId: string | null; cwd: string | null },
  rooms: readonly Pick<Room, 'id' | 'folder'>[],
): string | null {
  if (entry.roomId && rooms.some((r) => r.id === entry.roomId)) return entry.roomId;
  if (entry.cwd) return findRoomForFolder(rooms, entry.cwd)?.id ?? null;
  return null;
}

export function tileAgents<T extends { config: { id: string; roomId?: string | null } }>(
  agents: readonly T[],
  currentRoomId: string | null,
  allProjects: boolean,
): T[] {
  if (allProjects || currentRoomId === null) return [...agents];
  return agents.filter((a) => (a.config.roomId ?? null) === currentRoomId);
}

export function orderTiles(
  ids: readonly string[],
  prefs: Pick<ChatsPrefs, 'order' | 'pinned'>,
): string[] {
  const rank = new Map(prefs.order.map((id, i) => [id, i]));
  const pinned = new Set(prefs.pinned);
  return ids
    .map((id, index) => ({ id, index }))
    .sort((a, b) => {
      const pa = pinned.has(a.id) ? 0 : 1;
      const pb = pinned.has(b.id) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      const ra = rank.get(a.id) ?? prefs.order.length + a.index;
      const rb = rank.get(b.id) ?? prefs.order.length + b.index;
      return ra - rb || a.index - b.index;
    })
    .map((x) => x.id);
}

const toggled = (list: readonly string[], id: string): string[] =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

export const togglePinned = (prefs: ChatsPrefs, id: string): ChatsPrefs => ({
  ...prefs,
  pinned: toggled(prefs.pinned, id),
});

export const toggleCollapsed = (prefs: ChatsPrefs, id: string): ChatsPrefs => ({
  ...prefs,
  collapsed: toggled(prefs.collapsed, id),
});

// Forget agents that no longer exist (so a removed agent does not leave a ghost in the saved
// arrangement).
export function pruneGone(prefs: ChatsPrefs, existing: readonly string[]): ChatsPrefs {
  const alive = new Set(existing);
  const keep = (list: string[]) => list.filter((id) => alive.has(id));
  const next = {
    ...prefs,
    order: keep(prefs.order),
    pinned: keep(prefs.pinned),
    collapsed: keep(prefs.collapsed),
  };
  const same =
    next.order.length === prefs.order.length &&
    next.pinned.length === prefs.pinned.length &&
    next.collapsed.length === prefs.collapsed.length;
  return same ? prefs : next;
}

function withOrder(prefs: ChatsPrefs, shown: readonly string[]): ChatsPrefs {
  const rest = prefs.order.filter((id) => !shown.includes(id));
  return { ...prefs, order: [...shown, ...rest] };
}

export function moveTile(
  prefs: ChatsPrefs,
  shown: readonly string[],
  id: string,
  delta: -1 | 1,
): ChatsPrefs {
  const at = shown.indexOf(id);
  if (at < 0) return prefs;
  const to = at + delta;
  if (to < 0 || to >= shown.length) return prefs;
  const pinned = new Set(prefs.pinned);
  if (pinned.has(shown[to]!) !== pinned.has(id)) return prefs;
  const next = [...shown];
  next.splice(at, 1);
  next.splice(to, 0, id);
  return withOrder(prefs, next);
}

export function moveTileTo(
  prefs: ChatsPrefs,
  shown: readonly string[],
  id: string,
  target: string,
  after = false,
): ChatsPrefs {
  if (id === target || !shown.includes(id) || !shown.includes(target)) return prefs;
  const pinned = new Set(prefs.pinned);
  if (pinned.has(id) !== pinned.has(target)) return prefs;
  const next = shown.filter((x) => x !== id);
  const at = next.indexOf(target);
  next.splice(after ? at + 1 : at, 0, id);
  return withOrder(prefs, next);
}

export type MoveKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End';

// How many tiles fit across a width of `width` px with tiles at least `minTile` wide and `gap`
// between them.
export function columnsFor(width: number, minTile: number, gap: number): number {
  return Math.max(1, Math.floor((width + gap) / (minTile + gap)));
}

export function neighbor(
  ids: readonly string[],
  current: string | null,
  key: MoveKey,
  layout: ChatsLayout,
  columns: number,
): string | null {
  if (ids.length === 0) return null;
  const at = current === null ? -1 : ids.indexOf(current);
  if (at < 0) return key === 'End' ? ids.at(-1)! : ids[0]!;
  let to = at;
  if (key === 'ArrowLeft') to = at - 1;
  else if (key === 'ArrowRight') to = at + 1;
  else if (key === 'ArrowUp') to = layout === 'grid' ? at - columns : at;
  else if (key === 'ArrowDown') to = layout === 'grid' ? at + columns : at;
  else if (key === 'Home') to = 0;
  else if (key === 'End') to = ids.length - 1;
  if (to < 0 || to >= ids.length || to === at) return null;
  return ids[to]!;
}

export function isMoveKey(key: string): key is MoveKey {
  return ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key);
}

export function ctrlArrowMovesTiles(
  key: MoveKey,
  box: { value: string; selectionStart: number; selectionEnd: number } | null,
): boolean {
  if (box === null || box.value === '') return true;
  const collapsed = box.selectionStart === box.selectionEnd;
  if (key === 'ArrowLeft') return collapsed && box.selectionStart === 0;
  if (key === 'ArrowRight') return collapsed && box.selectionEnd === box.value.length;
  return false;
}

export function nextNeedingYou(
  ids: readonly string[],
  current: string | null,
  needs: ReadonlySet<string>,
): string | null {
  if (needs.size === 0) return null;
  const start = current === null ? -1 : ids.indexOf(current);
  for (let step = 1; step <= ids.length; step++) {
    const id = ids[(start + step + ids.length) % ids.length]!;
    if (needs.has(id)) return id;
  }
  return null;
}
