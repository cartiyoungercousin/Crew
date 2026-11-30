// The houses the user owns (moving between them)

import { TIER_IDS, roomsOf, tierRank, type Blueprint, type TierId } from '@shared/home/blueprint';
import type { LedgerEntry } from '@shared/home/economy';
import {
  checkPlacement,
  type CatalogLookup,
  type HomeLayout,
  type PlacedItem,
  type PlacementContext,
} from '@shared/home/layout';
import { migrateLayout, placementContextFor } from '@shared/home/migrate';
import { findPlacement } from '@shared/home/placement';
import { cleanRoomNames } from '@shared/home/roomNames';
import { checkStackReachability } from '@shared/nav/multiFloor';

export const KV_ARRANGEMENT_PREFIX = 'house_arrangement:';

export function arrangementKey(tier: TierId): string {
  return `${KV_ARRANGEMENT_PREFIX}${tier}`;
}

// One placed piece as a house remembers it.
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

export interface Arrangement {
  v: 1;
  savedAt: number;
  expansions: string[];
  items: ArrangedItem[];
  rooms: { roomId: string; floorMat: string | null; wallMat: string | null }[];
  roomNames: Record<string, string>;
  pins: Record<string, string>;
}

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
  };
}

export interface OwnedPiece {
  itemId: string;
  variant: string | null;
  source: string;
  acquiredAt: number;
}

export interface ComposeInput {
  /** The house the user lives in now, as it is */
  from: HomeLayout;
  fromBp: Blueprint;
  toBp: Blueprint;
  saved: Arrangement | null;
  expansions: readonly string[];
  owned: ReadonlyMap<string, OwnedPiece>;
  catalog: CatalogLookup;
}

export interface ComposeResult {
  layout: HomeLayout;
  toInventory: string[];
  carried: string[];
}

const rankOf = (catalog: CatalogLookup, it: PlacedItem): number => {
  const cat = catalog(it.itemId);
  return cat?.workSpot ? 0 : cat?.placeOn === 'surface' ? 2 : 1;
};

// Place `it` where it is, or (a floor or wall piece) at the nearest legal spot; null when it does
// not fit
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

export function composeHouse(input: ComposeInput): ComposeResult {
  const { from, fromBp, toBp, saved, owned, catalog } = input;
  const expansions = [...input.expansions];
  const ctx = placementContextFor(toBp, expansions, catalog);
  const rooms = roomsOf(toBp, expansions);
  let accepted: PlacedItem[] = [];
  const carried = new Set<string>();
  const byRank = (list: PlacedItem[]): PlacedItem[] =>
    [...list].sort((a, b) => rankOf(catalog, a) - rankOf(catalog, b));

  // 1. the house's own arrangement, piece by piece, where the user left it
  const savedUids = new Set(saved?.items.map((i) => i.uid) ?? []);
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
    }
    for (const it of byRank(pieces)) {
      const placed = placeOne(it, accepted, ctx);
      if (placed) accepted.push(placed);
    }
  }

  // 2. what comes along from the house the user leaves
  const comes = (it: PlacedItem): boolean => {
    if (!saved) return true;
    if (savedUids.has(it.uid)) return false;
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

  // 3. every seat, station, bed, door and stair stays reachable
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
  for (let guard = 0; guard < 60 && accepted.length > 0; guard++) {
    const reach = checkStackReachability(toBp, expansions, build(accepted), catalog);
    if (reach.ok) break;
    const blockers = reach.unreachable.flatMap((u) => u.blockers);
    const lastCarried = [...accepted].reverse().find((i) => carried.has(i.uid))?.uid;
    const drop = blockers.find((uid) => carried.has(uid)) ?? blockers[0] ?? lastCarried;
    if (!drop) break; // nothing of ours is in the way: the house itself is as it is
    const gone = withRiders(drop, accepted);
    accepted = accepted.filter((i) => !gone.has(i.uid));
    for (const uid of gone) carried.delete(uid);
  }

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
  return { layout, toInventory, carried: [...carried] };
}
