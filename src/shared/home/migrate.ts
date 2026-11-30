import { doorsOf, roomsOf, windowsOf, type Blueprint } from './blueprint';
import {
  checkPlacement,
  type CatalogLookup,
  type HomeLayout,
  type PlacedItem,
  type PlacementContext,
} from './layout';
import { isCar } from './parking';
import { DOOR_KEEP_DEPTH, blocksDoorway, findPlacement } from './placement';
import { degToYaw, rectAround, rotateY, snap, type Rect } from './geometry';
import { CHAIRS, rectGap } from './interiorRules';
import { cleanRoomNames } from './roomNames';

export interface MigrateResult {
  layout: HomeLayout;
  inventory: string[];
  moved: { uid: string; roomId: string; x: number; z: number }[];
  /** Bought expansions whose room is part of the new tier (kept, now a base room) */
  folded: string[];
  dropped: string[];
}

export function placementContextFor(
  bp: Blueprint,
  expansions: readonly string[],
  catalog: CatalogLookup,
): PlacementContext {
  return {
    blueprint: bp,
    rooms: roomsOf(bp, expansions),
    doors: doorsOf(bp, expansions),
    windows: windowsOf(bp),
    connectors: bp.connectors,
    catalog,
  };
}

export function followHost(item: PlacedItem, oldHost: PlacedItem, newHost: PlacedItem): PlacedItem {
  const turn = (((newHost.rot - oldHost.rot) % 360) + 360) % 360;
  // the item's offset in the host's own frame, turned to the host's new facing
  const local = rotateY(item.x - oldHost.x, item.z - oldHost.z, -degToYaw(oldHost.rot));
  const o = rotateY(local.x, local.z, degToYaw(newHost.rot));
  return {
    ...item,
    roomId: newHost.roomId,
    x: snap(newHost.x + o.x),
    z: snap(newHost.z + o.z),
    rot: (item.rot + turn) % 360,
  };
}

/** What goes along with a bigger piece when a room grows */
const FOLLOWS =
  /^(chair|chairCushion|chairDesk|chairModernCushion|chairRounded|stoolBar|stoolBarSquare|carverChair|oakStool|tavernStool|studioChair|wingChair|shellChair|tableCoffee|tableCoffeeGlass|slabTable|loungeSofaOttoman|loungeChair|nightstandLamp|rugRectangle|rugSquare|rugRound|rugRounded|persianRug|shagRug|grandRug|woolRug|atelierRug)$/;
const BAR = /^(kitchenCabinet|kitchenCounterDressed|barCounter)$/;
// How near its leader a follower stood (metres, edge to edge).
const FOLLOW_REACH = 1.6;
// Pieces nearer than this stand in one row (metres).
const ROW_GAP = 0.15;
/** A piece this near a wall keeps its distance to that wall */
const WALL_REACH = 1.5;

function roomShifts(
  items: readonly PlacedItem[],
  from: Rect,
  to: Rect,
  catalog: CatalogLookup,
): Map<string, { dx: number; dz: number; lead: string | null }> {
  const box = (it: PlacedItem): Rect => {
    const f = catalog(it.itemId)?.footprint;
    const yaw = degToYaw(it.rot);
    const o = f ? rotateY(f.dx ?? 0, f.dz ?? 0, yaw) : { x: 0, z: 0 };
    return rectAround(it.x + o.x, it.z + o.z, f?.w ?? 0, f?.d ?? 0, yaw);
  };
  const axis = (lo: number, hi: number, a0: number, a1: number, b0: number, b1: number): number => {
    const near = lo - a0;
    const far = a1 - hi;
    if (Math.abs(b1 - b0 - (a1 - a0)) < 1e-6) return b0 - a0;
    if (Math.min(near, far) > WALL_REACH) return snap((b0 + b1) / 2 - (a0 + a1) / 2);
    return near <= far ? b0 - a0 : b1 - a1;
  };
  // pieces that touch move as one
  const rows = new Map<string, Rect>();
  const inRows = items.filter((it) => {
    const c = catalog(it.itemId);
    return (
      !!c &&
      !c.walkable &&
      (c.placeOn === 'floor' || c.placeOn === 'wall') &&
      !FOLLOWS.test(it.itemId)
    );
  });
  const seen = new Set<string>();
  for (const first of inRows) {
    if (seen.has(first.uid)) continue;
    seen.add(first.uid);
    const row = [first];
    for (let i = 0; i < row.length; i++) {
      const b = box(row[i] as PlacedItem);
      for (const o of inRows)
        if (!seen.has(o.uid) && rectGap(b, box(o)) <= ROW_GAP) {
          seen.add(o.uid);
          row.push(o);
        }
    }
    const boxes = row.map(box);
    const all: Rect = {
      minX: Math.min(...boxes.map((b) => b.minX)),
      maxX: Math.max(...boxes.map((b) => b.maxX)),
      minZ: Math.min(...boxes.map((b) => b.minZ)),
      maxZ: Math.max(...boxes.map((b) => b.maxZ)),
    };
    for (const it of row) rows.set(it.uid, all);
  }
  const own = (it: PlacedItem): { dx: number; dz: number } => {
    const b = rows.get(it.uid) ?? box(it);
    return {
      dx: axis(b.minX, b.maxX, from.minX, from.maxX, to.minX, to.maxX),
      dz: axis(b.minZ, b.maxZ, from.minZ, from.maxZ, to.minZ, to.maxZ),
    };
  };
  const leaders = items.filter((it) => {
    const c = catalog(it.itemId);
    return (
      !!c &&
      c.placeOn === 'floor' &&
      !FOLLOWS.test(it.itemId) &&
      (c.workSpot || c.rest !== undefined || /^table/.test(it.itemId) || BAR.test(it.itemId))
    );
  });
  const out = new Map<string, { dx: number; dz: number; lead: string | null }>();
  for (const it of items) {
    let lead: PlacedItem | null = null;
    if (FOLLOWS.test(it.itemId)) {
      let best = FOLLOW_REACH;
      const b = box(it);
      for (const l of leaders) {
        // (only a stool belongs to a counter)
        if (BAR.test(l.itemId) && !/^(stoolBar|tavernStool)/.test(it.itemId)) continue;
        const q = box(l);
        const d = Math.hypot(
          Math.max(q.minX - b.maxX, 0, b.minX - q.maxX),
          Math.max(q.minZ - b.maxZ, 0, b.minZ - q.maxZ),
        );
        if (d < best) {
          best = d;
          lead = l;
        }
      }
    }
    out.set(it.uid, { ...own(lead ?? it), lead: lead?.uid ?? null });
  }
  return out;
}

function designedSpots(
  items: readonly PlacedItem[],
  fromBp: Blueprint,
  toBp: Blueprint,
  rooms: ReadonlyMap<string, { kind: string }>,
): Map<string, Pick<PlacedItem, 'x' | 'z' | 'rot'>> {
  const out = new Map<string, Pick<PlacedItem, 'x' | 'z' | 'rot'>>();
  const place = (e: { roomId: string; itemId: string }): string => `${e.roomId}:${e.itemId}`;
  const table = (bp: Blueprint, key: string | undefined): string | undefined =>
    bp.starter.find((e) => e.key === key)?.itemId;
  const was = new Map(fromBp.starter.map((e) => [`${place(e)}:${e.x}:${e.z}:${e.rot}`, e]));
  const free = new Map<string, Blueprint['starter'][number][]>();
  for (const e of toBp.starter) free.set(place(e), [...(free.get(place(e)) ?? []), e]);
  const untouched = items.flatMap((it) => {
    const e = was.get(`${place(it)}:${it.x}:${it.z}:${it.rot}`);
    const kind = rooms.get(it.roomId)?.kind;
    // (a chair goes with its table
    const lead = e?.key.split('-chair-')[0];
    if (e && lead !== e.key && table(fromBp, lead) !== table(toBp, lead)) return [];
    return e && kind && !/^(yard|pool|terrace)$/.test(kind) ? [{ it, key: e.key }] : [];
  });
  // the same piece of the set first (a chair stays with its table), then any of the same sort
  for (const byKey of [true, false])
    for (const { it, key } of untouched) {
      if (out.has(it.uid)) continue;
      const spots = free.get(place(it)) ?? [];
      const i = byKey ? spots.findIndex((e) => e.key === key) : 0;
      const spot = spots[i];
      if (!spot) continue;
      spots.splice(i, 1);
      out.set(it.uid, { x: spot.x, z: spot.z, rot: spot.rot });
    }
  return out;
}

export function migrateLayout(
  from: HomeLayout,
  fromBp: Blueprint,
  toBp: Blueprint,
  catalog: CatalogLookup,
): MigrateResult {
  const baseIds = new Set(toBp.floors.flatMap((f) => f.rooms.map((r) => r.id)));
  const slotIds = new Set(toBp.expansionSlots.map((s) => s.id));
  const folded = from.expansions.filter((e) => baseIds.has(e));
  const kept = from.expansions.filter((e) => !baseIds.has(e) && slotIds.has(e));
  const dropped = from.expansions.filter((e) => !baseIds.has(e) && !slotIds.has(e));
  const ctx = placementContextFor(toBp, kept, catalog);
  const newRooms = new Map(ctx.rooms.map((r) => [r.id, r]));
  const oldRooms = new Map(roomsOf(fromBp, from.expansions).map((r) => [r.id, r]));

  const all: PlacedItem[] = from.rooms.flatMap((r) => r.items);
  const designed = designedSpots(all, fromBp, toBp, newRooms);
  const rank = (it: PlacedItem): number => {
    const cat = catalog(it.itemId);
    if (cat?.placeOn === 'surface') return 4;
    return (cat?.workSpot ? 0 : 2) + (designed.has(it.uid) ? 0 : 1);
  };
  const ordered = [...all].sort((a, b) => rank(a) - rank(b)); // stable: placement order within a rank

  const shifts = new Map<string, { dx: number; dz: number; lead: string | null }>();
  for (const room of from.rooms) {
    const a = oldRooms.get(room.roomId);
    const b = newRooms.get(room.roomId);
    if (!a || !b) continue;
    // (outdoors, a lawn that grows keeps everything where it stood)
    if (a.kind !== 'yard')
      for (const [uid, s] of roomShifts(room.items, a.rect, b.rect, catalog)) shifts.set(uid, s);
  }

  // A room takes the new arrangement as a whole or keeps its own
  for (const room of from.rooms) {
    const oldRoom = oldRooms.get(room.roomId);
    const newRoom = newRooms.get(room.roomId);
    if (!oldRoom || !newRoom) continue;
    const goes = room.items.filter((it) => designed.has(it.uid));
    if (goes.length === 0) continue;
    const standing = room.items
      .filter((it) => !designed.has(it.uid))
      .map((it) => ({
        ...it,
        x: snap(it.x + (shifts.get(it.uid)?.dx ?? newRoom.rect.minX - oldRoom.rect.minX)),
        z: snap(it.z + (shifts.get(it.uid)?.dz ?? newRoom.rect.minZ - oldRoom.rect.minZ)),
      }));
    const fits = goes.every((it) => {
      const there = { ...it, ...designed.get(it.uid) };
      if (!checkPlacement(there, standing, ctx).ok) return false;
      standing.push(there);
      return true;
    });
    if (!fits) for (const it of goes) designed.delete(it.uid);
  }

  const accepted: PlacedItem[] = [];
  const inventory: string[] = [];
  const moved: MigrateResult['moved'] = [];
  // A surface item follows its host's translation (they share a room)
  const translated = new Map<string, PlacedItem>();

  for (const it of ordered) {
    const cat = catalog(it.itemId);
    const newRoom = newRooms.get(it.roomId);
    const oldRoom = oldRooms.get(it.roomId);
    // a car goes to a parking spot of the new house, whatever its garage is called there
    if (cat && isCar(cat)) {
      const spot = findPlacement(it, accepted, ctx);
      if (spot) accepted.push(spot);
      else inventory.push(it.uid);
      if (spot && (spot.x !== it.x || spot.z !== it.z || spot.rot !== it.rot))
        moved.push({ uid: it.uid, roomId: spot.roomId, x: spot.x, z: spot.z });
      continue;
    }
    if (!cat || !newRoom || !oldRoom) {
      inventory.push(it.uid);
      continue;
    }
    const dx = shifts.get(it.uid)?.dx ?? newRoom.rect.minX - oldRoom.rect.minX;
    const dz = shifts.get(it.uid)?.dz ?? newRoom.rect.minZ - oldRoom.rect.minZ;
    let shifted: PlacedItem = { ...it, x: snap(it.x + dx), z: snap(it.z + dz) };
    // (the new tier's place for it, unless something stands there already)
    const want = designed.get(it.uid);
    const spot = want && checkPlacement({ ...it, ...want }, accepted, ctx).ok ? want : undefined;
    if (spot) shifted = { ...it, ...spot };
    // a chair goes with its table when the table had to stand somewhere else
    const leadUid = shifts.get(it.uid)?.lead;
    const lead = leadUid ? translated.get(leadUid) : undefined;
    const oldLead = leadUid ? all.find((o) => o.uid === leadUid) : undefined;
    if (!spot && lead && oldLead && CHAIRS.has(it.itemId)) {
      const went = { x: lead.x - snap(oldLead.x + dx), z: lead.z - snap(oldLead.z + dz) };
      if (went.x !== 0 || went.z !== 0 || lead.rot !== oldLead.rot)
        shifted = followHost(it, oldLead, lead);
    }
    let placed: PlacedItem | null;
    if (cat.placeOn === 'surface') {
      // a surface item keeps its place on its host's top
      const oldHost = it.on ? all.find((o) => o.uid === it.on) : undefined;
      const host = it.on ? translated.get(it.on) : undefined;
      const onHost = host && oldHost ? followHost(it, oldHost, host) : shifted;
      placed = host && checkPlacement(onHost, accepted, ctx).ok ? onHost : null;
    } else if (
      spot ||
      (checkPlacement(shifted, accepted, ctx).ok && !blocksDoorway(shifted, ctx, DOOR_KEEP_DEPTH))
    ) {
      // (legal is not enough for an item the move puts in the way in through a door
      placed = shifted;
    } else {
      // the same facing first: a piece the move only nudged out of a doorway keeps facing the way
      // it did
      placed =
        findPlacement(shifted, accepted, ctx, { rotations: [shifted.rot] }) ??
        findPlacement(shifted, accepted, ctx);
      if (!placed) {
        const r = newRoom.rect;
        const maxRadius = Math.hypot(r.maxX - r.minX, r.maxZ - r.minZ) + 6;
        placed =
          findPlacement(shifted, accepted, ctx, { maxRadius, rotations: [shifted.rot] }) ??
          findPlacement(shifted, accepted, ctx, { maxRadius });
      }
    }
    if (!placed) {
      inventory.push(it.uid);
      continue;
    }
    if (placed.x !== it.x || placed.z !== it.z || placed.rot !== it.rot) {
      moved.push({ uid: it.uid, roomId: placed.roomId, x: placed.x, z: placed.z });
    }
    translated.set(it.uid, placed);
    accepted.push(placed);
  }

  const old = new Map(from.rooms.map((r) => [r.roomId, r]));
  const rooms = ctx.rooms.map((room) => ({
    roomId: room.id,
    floorMat: old.get(room.id)?.floorMat ?? null,
    wallMat: old.get(room.id)?.wallMat ?? null,
    items: accepted.filter((a) => a.roomId === room.id),
  }));
  // the user's room names follow the rooms that the new tier still has (room ids are stable)
  const roomNames = cleanRoomNames(from.roomNames, ctx.rooms);
  return {
    layout: {
      schema: 2,
      tier: toBp.tier,
      expansions: kept,
      rooms,
      ...(Object.keys(roomNames).length > 0 ? { roomNames } : {}),
      revision: from.revision,
    },
    inventory,
    moved,
    folded,
    dropped,
  };
}
