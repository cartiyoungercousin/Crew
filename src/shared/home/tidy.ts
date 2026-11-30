// Tidying a furnished house (interiorRules.ts)

import {
  CHAIRS,
  WALL_BACKED,
  isInterior,
  roomFitter,
  interiorIssues,
  type InteriorIssue,
} from './interiorRules';
import type { BlueprintRoom } from './blueprint';
import { seatsOf } from './catalog';
import { checkPlacement, type PlacedItem, type PlacementContext } from './layout';
import { followHost } from './migrate';
import { DOOR_KEEP_DEPTH, blocksDoorway, findPlacement } from './placement';

export interface TidyResult {
  items: PlacedItem[];
  removed: string[];
  moved: string[];
}

// The rules worst first: what is broken is fixed in this order.
const ORDER: readonly InteriorIssue['code'][] = [
  'overlap',
  'door_blocked',
  'loose_chair',
  'crowded_table',
  'off_wall',
  'board_hidden',
  'wall_hidden',
  'wall_overlap',
  'no_front',
  'window_blocked',
  'rug_overlap',
  'lone_seat',
  'stray',
  'bare_rug',
  'walkway',
];

function withRiders(uid: string, items: readonly PlacedItem[]): Set<string> {
  const out = new Set([uid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const it of items)
      if (it.on && out.has(it.on) && !out.has(it.uid)) {
        out.add(it.uid);
        grew = true;
      }
  }
  return out;
}

export function goodSpot(
  item: PlacedItem,
  others: readonly PlacedItem[],
  ctx: PlacementContext,
  maxRadius = 6,
  /** A further wish for the spot */
  also: (candidate: PlacedItem) => boolean = () => true,
): PlacedItem | null {
  // (only the room's own pieces can be in the way: the rooms do not overlap)
  const mates = others.filter((o) => o.roomId === item.roomId);
  const fits = roomFitter(item, mates, ctx, true);
  const accept = (c: PlacedItem): boolean => fits(c) && also(c);
  const turn = WALL_BACKED.has(item.itemId) ? undefined : [item.rot];
  return (
    findPlacement(item, mates, ctx, { maxRadius, accept, ...(turn ? { rotations: turn } : {}) }) ??
    (turn ? findPlacement(item, mates, ctx, { maxRadius, accept }) : null)
  );
}

export function tidyItems(
  items: readonly PlacedItem[],
  ctx: PlacementContext,
  // Only these pieces may be moved or put away (default: every piece).
  movable: (uid: string) => boolean = () => true,
): TidyResult {
  let list = [...items];
  const removed: string[] = [];
  const moved = new Set<string>();
  const tries = new Map<string, number>();
  const rooms = [...new Set(list.map((i) => i.roomId))];
  const counts = (i: InteriorIssue): boolean => i.uids.some(movable);
  // first every chair to its seat
  for (const chair of items) {
    if (!CHAIRS.has(chair.itemId) || !movable(chair.uid)) continue;
    const table = tableOf(chair, list, ctx);
    if (!table) continue;
    const seats = seatsFor(chair, table, ctx);
    if (seats.length === 0 || seats.some((s) => near(s, chair) < 0.3)) continue;
    const set = tableForChair(chair, list, ctx, movable, table);
    if (!set) continue;
    list = list.map((i) => set.find((q) => q.uid === i.uid) ?? i);
    for (const q of set) moved.add(q.uid);
  }
  for (const roomId of rooms) {
    for (let guard = 0; guard < 200; guard++) {
      const issues = interiorIssues(
        list.filter((i) => i.roomId === roomId),
        ctx,
        roomId,
      ).filter(counts);
      if (issues.length === 0) break;
      issues.sort((a, b) => ORDER.indexOf(a.code) - ORDER.indexOf(b.code));
      const issue = issues[0] as InteriorIssue;
      const uid =
        issue.code === 'walkway'
          ? blocker(issue, list, ctx, roomId, movable)
          : (issue.uids.find(movable) ?? null);
      const it = uid ? list.find((i) => i.uid === uid) : undefined;
      if (!uid || !it) break; // nothing of ours is in the way: the house itself is as it is
      // a chair that lost its table goes to a seat nobody has a chair at
      const seat = issue.code === 'loose_chair' ? freeSeat(it, list, ctx) : null;
      if (seat) {
        list = list.map((i) => (i.uid === uid ? seat : i));
        moved.add(uid);
        continue;
      }
      // ... or the table that lacks it moves to where there is room for the chair too
      const pair = issue.code === 'loose_chair' ? tableForChair(it, list, ctx, movable) : null;
      if (pair) {
        list = list.map((i) => pair.find((q) => q.uid === i.uid) ?? i);
        for (const q of pair) moved.add(q.uid);
        continue;
      }
      const n = (tries.get(uid) ?? 0) + 1;
      tries.set(uid, n);
      // a table takes its chairs along: they stand aside while it looks for a spot
      const chairs = chairsAt(it, list, ctx, movable);
      const others = list.filter((i) => i.uid !== uid && !chairs.includes(i));
      // a chair without a seat has nowhere to stand (its seats are the table's)
      const spot = CHAIRS.has(it.itemId) || n > 2 ? null : goodSpot(it, others, ctx);
      if (spot && riders(it, spot, list, ctx)) {
        list = list.map((i) => (i.uid === uid ? spot : i.on === uid ? carry(i, it, spot) : i));
        moved.add(uid);
        // (a chair that cannot stand at the table's new spot is loose now: the next rounds put it
        // away)
        for (const c of chairs) {
          const to = followHost(c, it, spot);
          const rest = list.filter((i) => i.uid !== c.uid);
          if (!checkPlacement(to, rest, ctx).ok) continue;
          list = list.map((i) => (i.uid === c.uid ? to : i));
          moved.add(c.uid);
        }
        continue;
      }
      const gone = withRiders(uid, list);
      list = list.filter((i) => !gone.has(i.uid));
      for (const g of gone) {
        removed.push(g);
        moved.delete(g);
      }
    }
  }
  // a piece put away early may fit again now that the others have moved
  for (const uid of [...removed]) {
    const it = items.find((i) => i.uid === uid);
    if (!it || it.on) continue;
    const back = [it, CHAIRS.has(it.itemId) ? freeSeat(it, list, ctx) : null].find(
      (c) =>
        c &&
        checkPlacement(c, list, ctx).ok &&
        !blocksDoorway(c, ctx, DOOR_KEEP_DEPTH) &&
        roomFitter(c, list, ctx, true)(c),
    );
    if (!back) continue;
    list.push(back);
    removed.splice(removed.indexOf(uid), 1);
    if (back !== it) moved.add(uid);
  }
  return { items: list, removed, moved: [...moved] };
}

const OTHER_ROOMS: readonly BlueprintRoom['kind'][] = ['living', 'work', 'bedroom'];

export function settleItems(
  items: readonly PlacedItem[],
  ctx: PlacementContext,
  keep: (uid: string) => boolean,
  movable: (uid: string) => boolean = () => true,
): TidyResult {
  const tidy = tidyItems(items, ctx, movable);
  const removed: string[] = [];
  for (const uid of tidy.removed) {
    const it = items.find((i) => i.uid === uid);
    const spot = it && !it.on && keep(uid) ? spotElsewhere(it, tidy.items, ctx) : null;
    if (spot) {
      tidy.items.push(spot);
      tidy.moved.push(uid);
    } else removed.push(uid);
  }
  return { ...tidy, removed };
}

// A good spot for `it` in another room of its kind, or of the likeliest kinds, or null.
export function spotElsewhere(
  it: PlacedItem,
  list: readonly PlacedItem[],
  ctx: PlacementContext,
): PlacedItem | null {
  const own = ctx.rooms.find((r) => r.id === it.roomId);
  const rank = (r: BlueprintRoom): number =>
    r.kind === own?.kind ? -1 : OTHER_ROOMS.indexOf(r.kind);
  const rooms = ctx.rooms
    .filter((r) => r.id !== it.roomId && isInterior(r) && (rank(r) >= 0 || r.kind === own?.kind))
    .sort((a, b) => rank(a) - rank(b));
  for (const r of rooms) {
    const at: PlacedItem = {
      ...it,
      roomId: r.id,
      x: (r.rect.minX + r.rect.maxX) / 2,
      z: (r.rect.minZ + r.rect.maxZ) / 2,
    };
    const spot = goodSpot(
      at,
      list,
      ctx,
      Math.max(r.rect.maxX - r.rect.minX, r.rect.maxZ - r.rect.minZ),
    );
    if (spot) return spot;
  }
  return null;
}

const near = (a: PlacedItem, b: PlacedItem): number => Math.hypot(a.x - b.x, a.z - b.z);

function tableOf(
  chair: PlacedItem,
  list: readonly PlacedItem[],
  ctx: PlacementContext,
): PlacedItem | null {
  let best: PlacedItem | null = null;
  for (const t of list)
    if (
      t.roomId === chair.roomId &&
      seatsOf(ctx.catalog(t.itemId)) > 0 &&
      near(t, chair) < 2.2 &&
      (!best || near(t, chair) < near(best, chair))
    )
      best = t;
  return best;
}

function chairsAt(
  table: PlacedItem,
  list: readonly PlacedItem[],
  ctx: PlacementContext,
  movable: (uid: string) => boolean,
): PlacedItem[] {
  if (seatsOf(ctx.catalog(table.itemId)) === 0) return [];
  const tables = list.filter(
    (i) => i.roomId === table.roomId && seatsOf(ctx.catalog(i.itemId)) > 0,
  );
  return list.filter(
    (c) =>
      CHAIRS.has(c.itemId) &&
      c.roomId === table.roomId &&
      movable(c.uid) &&
      near(c, table) < 2.2 &&
      tables.every((t) => near(c, table) <= near(c, t)),
  );
}

// where the chairs of a work spot stand (its own frame), as the blueprints furnish it
function seatOffsets(itemId: string, ctx: PlacementContext): PlacedItem[] {
  const key = `${ctx.blueprint.tier}:${itemId}`;
  const known = offsets.get(key);
  if (known) return known;
  const starter = ctx.blueprint.starter;
  let best: PlacedItem[] = [];
  for (const t of starter) {
    if (t.itemId !== itemId) continue;
    const at = starter.filter((c) => c.key.startsWith(`${t.key}-chair-`));
    if (at.length <= best.length) continue;
    const table: PlacedItem = { ...t, uid: t.key, variant: null };
    best = at.map((c) =>
      followHost({ ...c, uid: c.key, variant: null }, table, { ...table, x: 0, z: 0, rot: 0 }),
    );
  }
  offsets.set(key, best);
  return best;
}
const offsets = new Map<string, PlacedItem[]>();

function freeSeat(
  chair: PlacedItem,
  list: readonly PlacedItem[],
  ctx: PlacementContext,
): PlacedItem | null {
  const rest = list.filter((i) => i.uid !== chair.uid && i.roomId === chair.roomId);
  const seats = rest.flatMap((t) => seatsFor(chair, t, ctx));
  const far = (s: PlacedItem): number => Math.hypot(s.x - chair.x, s.z - chair.z);
  seats.sort((a, b) => far(a) - far(b));
  return seats.find((s) => chairFits(s, rest, ctx)) ?? null;
}

/** `chair` at each seat of the work spot `t` */
function seatsFor(chair: PlacedItem, t: PlacedItem, ctx: PlacementContext): PlacedItem[] {
  if (seatsOf(ctx.catalog(t.itemId)) === 0) return [];
  const origin: PlacedItem = { ...t, x: 0, z: 0, rot: 0 };
  return seatOffsets(t.itemId, ctx).map((o) => ({
    ...followHost(o, origin, t),
    uid: chair.uid,
    itemId: chair.itemId,
    variant: chair.variant,
  }));
}

const chairFits = (s: PlacedItem, rest: readonly PlacedItem[], ctx: PlacementContext): boolean =>
  checkPlacement(s, rest, ctx).ok &&
  !blocksDoorway(s, ctx, DOOR_KEEP_DEPTH) &&
  roomFitter(s, rest, ctx)(s);

/** A work spot that lacks a chair, moved with `chair` to where both fit, or null */
function tableForChair(
  chair: PlacedItem,
  list: readonly PlacedItem[],
  ctx: PlacementContext,
  movable: (uid: string) => boolean,
  only: PlacedItem | null = null,
): PlacedItem[] | null {
  const rest = list.filter((i) => i.uid !== chair.uid && i.roomId === chair.roomId);
  const lacks = rest
    .filter((t) => !only || t.uid === only.uid)
    .filter((t) => {
      const seats = seatsOf(ctx.catalog(t.itemId));
      return seats > 0 && movable(t.uid) && chairsAt(t, rest, ctx, () => true).length < seats;
    })
    .filter((t) => !list.some((i) => i.on === t.uid))
    .sort(
      (a, b) => Math.hypot(a.x - chair.x, a.z - chair.z) - Math.hypot(b.x - chair.x, b.z - chair.z),
    );
  for (const t of lacks) {
    const set = chairsAt(t, rest, ctx, movable);
    const others = rest.filter((i) => i.uid !== t.uid && !set.includes(i));
    // (the chairs it has go along: each at a seat of the new spot)
    const seated = (at: PlacedItem): PlacedItem[] | null => {
      const all: PlacedItem[] = [at];
      for (const c of [...set, chair]) {
        const s = seatsFor(c, at, ctx).find((q) => chairFits(q, [...others, ...all], ctx));
        if (!s) return null;
        all.push(s);
      }
      return all;
    };
    // (where it stands, when the chair fits there after all)
    const spot = seated(t) ? t : goodSpot(t, others, ctx, 6, (c) => seated(c) !== null);
    const all = spot ? seated(spot) : null;
    if (all) return all;
  }
  return null;
}
function blocker(
  issue: InteriorIssue,
  list: readonly PlacedItem[],
  ctx: PlacementContext,
  roomId: string,
  movable: (uid: string) => boolean,
): string | null {
  const mine = list.filter((i) => i.roomId === roomId);
  const count = interiorIssues(mine, ctx, roomId).filter((i) => i.code === 'walkway').length;
  const uids = issue.uids.filter(movable);
  for (const uid of uids) {
    const gone = withRiders(uid, mine);
    const left = interiorIssues(
      mine.filter((i) => !gone.has(i.uid)),
      ctx,
      roomId,
    ).filter((i) => i.code === 'walkway').length;
    if (left < count) return uid;
  }
  return uids[0] ?? null;
}

function carry(rider: PlacedItem, from: PlacedItem, to: PlacedItem): PlacedItem {
  // (riders keep their offset; the host keeps its facing on a move that carries riders, see
  // riders())
  return { ...rider, x: rider.x + (to.x - from.x), z: rider.z + (to.z - from.z) };
}

function riders(
  from: PlacedItem,
  to: PlacedItem,
  list: readonly PlacedItem[],
  ctx: PlacementContext,
): boolean {
  const on = list.filter((i) => i.on === from.uid);
  if (on.length === 0) return true;
  if (to.rot !== from.rot) return false;
  const others = list.filter((i) => i.uid !== from.uid && i.on !== from.uid);
  return on.every((r) => checkPlacement(carry(r, from, to), [...others, to], ctx).ok);
}
