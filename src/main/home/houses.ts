// The houses the user owns (moving between them)

import { TIER_IDS, roomsOf, tierRank, type Blueprint, type TierId } from '@shared/home/blueprint';
import type { LedgerEntry } from '@shared/home/economy';
import { CHAIRS } from '@shared/home/interiorRules';
import {
  checkPlacement,
  type CatalogLookup,
  type HomeLayout,
  type PlacedItem,
  type PlacementContext,
} from '@shared/home/layout';
import { migrateLayout, placementContextFor } from '@shared/home/migrate';
import { isCar } from '@shared/home/parking';
import { findPlacement } from '@shared/home/placement';
import { YARD_RULES_VERSION, tidyYard } from '@shared/home/yard';
import { cleanRoomNames } from '@shared/home/roomNames';
import { settleItems, tidyItems } from '@shared/home/tidy';
import { checkStackReachability, type StackUnreachable } from '@shared/nav/multiFloor';

export const KV_ARRANGEMENT_PREFIX = 'house_arrangement:';

export function arrangementKey(tier: TierId): string {
  return `${KV_ARRANGEMENT_PREFIX}${tier}`;
}

export interface ArrangedItem {
  uid: string;
  itemId: string;
  roomId: string;
  x: number;
  z: number;
  rot: number;
  mountY: number | null;
  onUid: string | null;
}

const RULES = 4;
const DESIGNED: Partial<Record<TierId, number>> = { cabin: 4, cottage: 4, house: 4 };

export interface Arrangement {
  v: 1;
  savedAt: number;
  expansions: string[];
  items: ArrangedItem[];
  rooms: { roomId: string; floorMat: string | null; wallMat: string | null }[];
  roomNames: Record<string, string>;
  pins: Record<string, string>;
  tidy?: number;
  // The yard rules it was kept by (yard.ts)
  yard?: number;
}

// Ledger ids given back by the one-time v1 refund (refund:house-v2:<id>): those spends no longer
// buy anything
function refundedIds(rows: readonly LedgerEntry[]): Set<string> {
  const out = new Set<string>();
  for (const r of rows) {
    if (r.reason !== 'refund') continue;
    const m = /^refund:house-v2:(.+)$/.exec(r.sourceKey);
    if (m?.[1]) out.add(m[1]);
  }
  return out;
}

function boughtIds(rows: readonly LedgerEntry[], reason: string): string[] {
  const refunded = refundedIds(rows);
  const out: string[] = [];
  for (const r of rows) {
    if (r.reason !== reason || r.amount >= 0 || refunded.has(r.id)) continue;
    const prefix = `${reason}:`;
    if (r.sourceKey.startsWith(prefix))
      out.push(r.sourceKey.slice(prefix.length).replace(/#\d+$/, ''));
  }
  return out;
}

export function ownedTiers(current: TierId, rows: readonly LedgerEntry[]): TierId[] {
  const ranks = boughtIds(rows, 'tier_upgrade')
    .filter((id): id is TierId => (TIER_IDS as readonly string[]).includes(id))
    .map((t) => tierRank(t));
  let lo = tierRank(current);
  let hi = lo;
  if (ranks.length > 0) {
    lo = Math.min(lo, Math.max(0, Math.min(...ranks) - 1));
    hi = Math.max(hi, ...ranks);
  }
  return TIER_IDS.slice(lo, hi + 1);
}

export function ownedSlots(rows: readonly LedgerEntry[]): Set<string> {
  return new Set(boughtIds(rows, 'room_expansion'));
}

export function makeArrangement(
  layout: HomeLayout,
  pins: Record<string, string>,
  savedAt: number,
): Arrangement {
  return {
    v: 1,
    savedAt,
    expansions: [...layout.expansions],
    items: layout.rooms.flatMap((r) =>
      r.items.map((it) => ({
        uid: it.uid,
        itemId: it.itemId,
        roomId: r.roomId,
        x: it.x,
        z: it.z,
        rot: it.rot,
        mountY: it.mountY ?? null,
        onUid: it.on ?? null,
      })),
    ),
    rooms: layout.rooms.map((r) => ({
      roomId: r.roomId,
      floorMat: r.floorMat,
      wallMat: r.wallMat,
    })),
    roomNames: { ...(layout.roomNames ?? {}) },
    pins: { ...pins },
    tidy: RULES,
    yard: YARD_RULES_VERSION,
  };
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isRec = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseArrangement(raw: unknown): Arrangement | null {
  if (!isRec(raw) || raw.v !== 1 || !isNum(raw.savedAt)) return null;
  if (!Array.isArray(raw.expansions) || !Array.isArray(raw.items) || !Array.isArray(raw.rooms))
    return null;
  const items: ArrangedItem[] = [];
  for (const it of raw.items) {
    if (!isRec(it) || !isStr(it.uid) || !isStr(it.itemId) || !isStr(it.roomId)) continue;
    if (!isNum(it.x) || !isNum(it.z) || !isNum(it.rot)) continue;
    items.push({
      uid: it.uid,
      itemId: it.itemId,
      roomId: it.roomId,
      x: it.x,
      z: it.z,
      rot: it.rot,
      mountY: isNum(it.mountY) ? it.mountY : null,
      onUid: isStr(it.onUid) ? it.onUid : null,
    });
  }
  const rooms: Arrangement['rooms'] = [];
  for (const r of raw.rooms) {
    if (!isRec(r) || !isStr(r.roomId)) continue;
    rooms.push({
      roomId: r.roomId,
      floorMat: isStr(r.floorMat) ? r.floorMat : null,
      wallMat: isStr(r.wallMat) ? r.wallMat : null,
    });
  }
  const strMap = (v: unknown): Record<string, string> =>
    isRec(v)
      ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => isStr(e[1])))
      : {};
  return {
    v: 1,
    savedAt: raw.savedAt,
    expansions: raw.expansions.filter(isStr),
    items,
    rooms,
    roomNames: strMap(raw.roomNames),
    pins: strMap(raw.pins),
    ...(isNum(raw.tidy) ? { tidy: raw.tidy } : {}),
    ...(isNum(raw.yard) ? { yard: raw.yard } : {}),
  };
}

// Was this house left with its rooms in the house's own design (refit.ts)?
export function wearsDesign(saved: Arrangement | null, tier: TierId): boolean {
  return (saved?.tidy ?? 0) >= (DESIGNED[tier] ?? 3);
}

export function yardKept(saved: Arrangement | null, expansions: readonly string[]): boolean {
  if (!saved || saved.yard !== YARD_RULES_VERSION) return false;
  return (
    saved.expansions.length === expansions.length &&
    expansions.every((e) => saved.expansions.includes(e))
  );
}

/** What the home knows about one owned piece (its item row) */
export interface OwnedPiece {
  itemId: string;
  variant: string | null;
  source: string;
  acquiredAt: number;
}

export interface ComposeInput {
  from: HomeLayout;
  fromBp: Blueprint;
  toBp: Blueprint;
  saved: Arrangement | null;
  expansions: readonly string[];
  // Every piece the user owns, by uid.
  owned: ReadonlyMap<string, OwnedPiece>;
  catalog: CatalogLookup;
}

export interface ComposeResult {
  layout: HomeLayout;
  // Pieces placed in the old house that are not placed in the new one (they wait in the inventory).
  toInventory: string[];
  // Pieces that came along from the old house.
  carried: string[];
  stored: string[];
}

const rankOf = (catalog: CatalogLookup, it: PlacedItem): number => {
  const cat = catalog(it.itemId);
  return cat?.workSpot ? 0 : cat?.placeOn === 'surface' ? 2 : 1;
};

function placeOne(
  it: PlacedItem,
  accepted: readonly PlacedItem[],
  ctx: PlacementContext,
): PlacedItem | null {
  if (checkPlacement(it, accepted, ctx).ok) return it;
  if (ctx.catalog(it.itemId)?.placeOn === 'surface') return null;
  return (
    findPlacement(it, accepted, ctx, { rotations: [it.rot] }) ?? findPlacement(it, accepted, ctx)
  );
}

function withRiders(uid: string, items: readonly PlacedItem[]): Set<string> {
  const out = new Set([uid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const it of items) {
      if (it.on && out.has(it.on) && !out.has(it.uid)) {
        out.add(it.uid);
        grew = true;
      }
    }
  }
  return out;
}

export function pieceInTheWay(
  unreachable: readonly Pick<StackUnreachable, 'blockers' | 'nearby'>[],
  items: readonly PlacedItem[],
  carried: ReadonlySet<string>,
  catalog: CatalogLookup,
): string | undefined {
  const blockers = unreachable.flatMap((u) => u.blockers);
  const byUid = new Map(items.map((i) => [i.uid, i]));
  const near = [...unreachable.flatMap((u) => u.nearby), ...[...byUid.keys()].reverse()].filter(
    (uid) => carried.has(uid) && byUid.has(uid),
  );
  const drives = (uid: string): boolean =>
    catalog(byUid.get(uid)?.itemId ?? '')?.category === 'car';
  return (
    blockers.find((uid) => carried.has(uid)) ??
    blockers[0] ??
    near.find((uid) => !drives(uid)) ??
    near[0]
  );
}

export function clearWays(
  items: readonly PlacedItem[],
  layoutOf: (items: readonly PlacedItem[]) => HomeLayout,
  bp: Blueprint,
  expansions: readonly string[],
  first: ReadonlySet<string>,
  catalog: CatalogLookup,
): { items: PlacedItem[]; removed: string[] } {
  let left = [...items];
  const removed: string[] = [];
  for (let guard = 0; guard < 60 && left.length > 0; guard++) {
    const reach = checkStackReachability(bp, expansions, layoutOf(left), catalog);
    if (reach.ok) break;
    const drop = pieceInTheWay(reach.unreachable, left, first, catalog);
    if (!drop) break; // nothing of ours is in the way: the house itself is as it is
    const gone = withRiders(drop, left);
    left = left.filter((i) => !gone.has(i.uid));
    removed.push(...gone);
  }
  return { items: left, removed };
}

export function composeHouse(input: ComposeInput): ComposeResult {
  const { from, fromBp, toBp, saved, owned, catalog } = input;
  const expansions = [...input.expansions];
  const ctx = placementContextFor(toBp, expansions, catalog);
  const rooms = roomsOf(toBp, expansions);
  let accepted: PlacedItem[] = [];
  const carried = new Set<string>();
  const byRank = (list: PlacedItem[]): PlacedItem[] =>
    [...list].sort((a, b) => rankOf(catalog, a) - rankOf(catalog, b));

  const build = (items: readonly PlacedItem[]): HomeLayout => ({
    schema: 2,
    tier: toBp.tier,
    expansions,
    revision: from.revision,
    rooms: rooms.map((room) => ({
      roomId: room.id,
      floorMat: null,
      wallMat: null,
      items: items.filter((i) => i.roomId === room.id),
    })),
  });

  // 1. the house's own arrangement, piece by piece, where the user left it
  const savedUids = new Set(saved?.items.map((i) => i.uid) ?? []);
  // (the user's own pieces of this house, to tell which of them had to give way)
  const arranged = new Set<string>();
  if (saved) {
    const pieces: PlacedItem[] = [];
    for (const s of saved.items) {
      const row = owned.get(s.uid);
      if (!row || row.itemId !== s.itemId) continue; // no longer owned, or not the same piece
      const it: PlacedItem = {
        uid: s.uid,
        itemId: s.itemId,
        roomId: s.roomId,
        x: s.x,
        z: s.z,
        rot: s.rot,
        variant: row.variant,
      };
      if (s.mountY !== null) it.mountY = s.mountY;
      if (s.onUid !== null) it.on = s.onUid;
      pieces.push(it);
      arranged.add(s.uid);
    }
    for (const it of byRank(pieces)) {
      const placed = placeOne(it, accepted, ctx);
      if (placed) accepted.push(placed);
    }
    // (an arrangement kept from before the yard had rules may block its own driveway
    const kept = yardKept(saved, expansions);
    accepted = tidyYard(build(accepted), toBp, ctx, {
      fromHouse: (uid) => owned.get(uid)?.source !== 'purchase',
      ...(kept ? { keep: (uid: string) => savedUids.has(uid) } : {}),
    }).layout.rooms.flatMap((r) => r.items);
  }

  const comes = (it: PlacedItem): boolean => {
    if (!saved) return true;
    if (savedUids.has(it.uid)) return false;
    // (the user drives over
    if (isCar(catalog(it.itemId))) return true;
    const row = owned.get(it.uid);
    return row !== undefined && row.source === 'purchase' && row.acquiredAt > saved.savedAt;
  };
  const coming = new Set(
    from.rooms
      .flatMap((r) => r.items)
      .filter(comes)
      .map((i) => i.uid),
  );
  for (const r of from.rooms)
    for (const it of r.items) if (it.on && !coming.has(it.on)) coming.delete(it.uid);
  if (coming.size > 0) {
    const moving: HomeLayout = {
      ...from,
      rooms: from.rooms.map((r) => ({ ...r, items: r.items.filter((i) => coming.has(i.uid)) })),
    };
    const moved = migrateLayout(moving, fromBp, toBp, catalog);
    for (const it of byRank(moved.layout.rooms.flatMap((r) => r.items))) {
      const placed = placeOne(it, accepted, ctx);
      if (placed) {
        accepted.push(placed);
        carried.add(placed.uid);
      }
    }
  }

  // what came along stands the way a room is furnished (interiorRules.ts), or waits in the
  // inventory
  const kept = wearsDesign(saved, toBp.tier);
  const settled = settleItems(
    accepted,
    ctx,
    (uid) => owned.get(uid)?.source === 'purchase',
    (uid) => !kept || carried.has(uid),
  );
  accepted = settled.items;
  for (const uid of settled.removed) carried.delete(uid);

  // 3. every seat, station, bed, door and stair stays reachable
  const open = clearWays(accepted, build, toBp, expansions, carried, catalog);
  accepted = open.items;
  for (const uid of open.removed) carried.delete(uid);
  // (a table that went to the inventory takes its chairs along)
  const chairs = new Set(accepted.filter((i) => CHAIRS.has(i.itemId)).map((i) => i.uid));
  accepted = tidyItems(
    accepted,
    ctx,
    (uid) => chairs.has(uid) && (!kept || carried.has(uid)),
  ).items;

  // paint and room names
  const savedMats = new Map(saved?.rooms.map((r) => [r.roomId, r]) ?? []);
  const fromMats = new Map(from.rooms.map((r) => [r.roomId, r]));
  const layout = build(accepted);
  layout.rooms = layout.rooms.map((r) => {
    const mats = savedMats.get(r.roomId) ?? fromMats.get(r.roomId);
    return { ...r, floorMat: mats?.floorMat ?? null, wallMat: mats?.wallMat ?? null };
  });
  const roomNames = cleanRoomNames(saved ? saved.roomNames : from.roomNames, rooms);
  if (Object.keys(roomNames).length > 0) layout.roomNames = roomNames;

  const placedNow = new Set(accepted.map((i) => i.uid));
  const toInventory = from.rooms
    .flatMap((r) => r.items)
    .map((i) => i.uid)
    .filter((uid) => !placedNow.has(uid));
  const stored = [...arranged].filter((uid) => !placedNow.has(uid));
  return {
    layout,
    toInventory: [...new Set([...toInventory, ...stored])],
    carried: [...carried],
    stored,
  };
}
