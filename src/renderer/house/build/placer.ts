// The Placer's rules (Crew House C8): where a ghost goes for the cursor, and whether it may stay
﻿// there

import {
  connectorBlockRects,
  doorClearanceRects,
  type BlueprintRoom,
} from '@shared/home/blueprint';
import type { CatalogItem } from '@shared/home/catalog';
import {
  GRID,
  ROTATION_STEP_DEG,
  degToYaw,
  pointInRect,
  snap,
  type Rect,
  type Vec2,
} from '@shared/home/geometry';
import {
  checkPlacement,
  interior,
  itemCover,
  levelOfRoom,
  type CatalogLookup,
  type PlacedItem,
  type PlacementCheck,
  type PlacementContext,
  type PlacementProblem,
} from '@shared/home/layout';
import { firstOverlap, itemBox } from '@shared/home/overlap';
import { isCar, parkingSpotOf, parkingSpotsOf } from '@shared/home/parking';
import { wallRot } from '@shared/home/placement';
import { overWater, poolBasin } from '@shared/home/yard';
import { levelY, roomFloorY } from '../world/plan';

// R turns 90 degrees, Shift+R 15; the result is always in [0, 360) on the 15 degree grid.
export function nextRotation(rot: number, fine: boolean): number {
  const step = fine ? ROTATION_STEP_DEG : 90;
  return (((Math.round((rot + step) / ROTATION_STEP_DEG) * ROTATION_STEP_DEG) % 360) + 360) % 360;
}

export function turnBy(rot: number, dir: 1 | -1, fine = false): number {
  const step = (fine ? ROTATION_STEP_DEG : 90) * dir;
  return (((Math.round((rot + step) / ROTATION_STEP_DEG) * ROTATION_STEP_DEG) % 360) + 360) % 360;
}

export { itemCover };

function clickArea(item: PlacedItem, cat: CatalogItem | undefined): Rect {
  const cover = itemCover(item, cat);
  if (cover) return cover;
  const r = 0.25;
  return { minX: item.x - r, maxX: item.x + r, minZ: item.z - r, maxZ: item.z + r };
}

export function roomsOnLevel(ctx: PlacementContext, level: number): BlueprintRoom[] {
  return ctx.rooms.filter((r) => levelOfRoom(ctx, r.id) === level);
}

function distanceToRect(p: Vec2, r: Rect): number {
  const dx = Math.max(r.minX - p.x, 0, p.x - r.maxX);
  const dz = Math.max(r.minZ - p.z, 0, p.z - r.maxZ);
  return Math.hypot(dx, dz);
}

/** The room containing a point of a level, or null */
export function roomAtPoint(ctx: PlacementContext, level: number, p: Vec2): BlueprintRoom | null {
  return roomsOnLevel(ctx, level).find((r) => pointInRect(p, r.rect)) ?? null;
}

export function roomNearPoint(ctx: PlacementContext, level: number, p: Vec2): BlueprintRoom | null {
  const inside = roomAtPoint(ctx, level, p);
  if (inside) return inside;
  let best: BlueprintRoom | null = null;
  let bestD = Infinity;
  for (const r of roomsOnLevel(ctx, level)) {
    const d = distanceToRect(p, r.rect);
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

export interface GhostRequest {
  cat: CatalogItem;
  uid: string;
  variant: string | null;
  rot: number;
  /** The cursor on the floor plane, in lot coordinates */
  at: Vec2;
  level: number;
  mountY?: number;
}

function pushInside(item: PlacedItem, cat: CatalogItem, room: BlueprintRoom): PlacedItem {
  const cover = itemCover(item, cat);
  if (!cover) return item;
  const inner = interior(room);
  const step = (need: number): number => (need > 0 ? Math.ceil(need / GRID - 1e-9) * GRID : 0);
  let dx = 0;
  let dz = 0;
  if (cover.maxX - cover.minX <= inner.maxX - inner.minX) {
    dx = step(inner.minX - cover.minX) || -step(cover.maxX - inner.maxX);
  }
  if (cover.maxZ - cover.minZ <= inner.maxZ - inner.minZ) {
    dz = step(inner.minZ - cover.minZ) || -step(cover.maxZ - inner.maxZ);
  }
  return dx === 0 && dz === 0 ? item : { ...item, x: snap(item.x + dx), z: snap(item.z + dz) };
}

function nearestWall(
  room: BlueprintRoom,
  p: Vec2,
): { side: 'minX' | 'maxX' | 'minZ' | 'maxZ'; distance: number } {
  const r = room.rect;
  const sides = [
    { side: 'minX' as const, distance: Math.abs(p.x - r.minX) },
    { side: 'maxX' as const, distance: Math.abs(p.x - r.maxX) },
    { side: 'minZ' as const, distance: Math.abs(p.z - r.minZ) },
    { side: 'maxZ' as const, distance: Math.abs(p.z - r.maxZ) },
  ];
  return sides.reduce((a, b) => (b.distance < a.distance ? b : a));
}

// How far a wall item reaches for a wall (metres): nearer than this and the ghost hangs on the
// wall.
export const WALL_REACH = 1.6;

function wallGhost(req: GhostRequest, room: BlueprintRoom): PlacedItem {
  const { side } = nearestWall(room, req.at);
  const r = room.rect;
  const half = (req.cat.footprint?.w ?? 0.6) / 2;
  const alongX = side === 'minZ' || side === 'maxZ';
  const lo = (alongX ? r.minX : r.minZ) + half;
  const hi = (alongX ? r.maxX : r.maxZ) - half;
  const want = snap(alongX ? req.at.x : req.at.z);
  const loG = Math.ceil(lo / GRID - 1e-9) * GRID;
  const hiG = Math.floor(hi / GRID + 1e-9) * GRID;
  const along = loG > hiG ? snap((lo + hi) / 2) : Math.min(hiG, Math.max(loG, want));
  const at =
    side === 'minX'
      ? { x: r.minX, z: along }
      : side === 'maxX'
        ? { x: r.maxX, z: along }
        : side === 'minZ'
          ? { x: along, z: r.minZ }
          : { x: along, z: r.maxZ };
  const item: PlacedItem = {
    uid: req.uid,
    itemId: req.cat.id,
    roomId: room.id,
    x: at.x,
    z: at.z,
    rot: wallRot(side),
    variant: req.variant,
  };
  if (req.mountY !== undefined) item.mountY = req.mountY;
  return item;
}

export function ghostAt(
  req: GhostRequest,
  others: readonly PlacedItem[],
  ctx: PlacementContext,
): PlacedItem {
  const { cat } = req;
  const room = roomNearPoint(ctx, req.level, req.at);
  const base: PlacedItem = {
    uid: req.uid,
    itemId: cat.id,
    roomId: room?.id ?? '',
    x: snap(req.at.x),
    z: snap(req.at.z),
    rot: req.rot,
    variant: req.variant,
  };
  if (!room) return base;
  if (cat.placeOn === 'wall') return wallGhost(req, room);
  if (cat.placeOn === 'surface') {
    const host = hostAt(req.at, req.level, others, ctx, req.uid);
    if (!host) return base;
    const hostCover = itemCover(host, ctx.catalog(host.itemId));
    const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
    return {
      ...base,
      roomId: host.roomId,
      on: host.uid,
      x: hostCover ? snap(clamp(req.at.x, hostCover.minX, hostCover.maxX)) : base.x,
      z: hostCover ? snap(clamp(req.at.z, hostCover.minZ, hostCover.maxZ)) : base.z,
    };
  }
  if (isCar(cat)) {
    // a car drops into the nearest parking spot of the floor in view that is still free
    const near = parkingSpotsOf(ctx.blueprint)
      .filter(
        (s) =>
          s.size === 'car' &&
          levelOfRoom(ctx, s.roomId) === req.level &&
          !others.some(
            (o) => o.uid !== req.uid && parkingSpotOf(o, ctx.catalog(o.itemId), [s]) !== null,
          ),
      )
      .map((s) => ({ s, d: Math.hypot(s.x - req.at.x, s.z - req.at.z) }))
      .sort((a, b) => a.d - b.d)[0];
    if (near && near.d < 5)
      return {
        ...base,
        roomId: near.s.roomId,
        x: snap(near.s.x),
        z: snap(near.s.z),
        rot: Math.abs(req.rot - near.s.rot) % 360 === 180 ? req.rot : near.s.rot,
      };
  }
  return pushInside(base, cat, room);
}

/** The topmost desk, table or shelf under a point on a level (surface items stand on it) */
export function hostAt(
  p: Vec2,
  level: number,
  items: readonly PlacedItem[],
  ctx: PlacementContext,
  ignoreUid?: string,
): PlacedItem | null {
  let best: { item: PlacedItem; height: number } | null = null;
  for (const it of items) {
    if (it.uid === ignoreUid || levelOfRoom(ctx, it.roomId) !== level) continue;
    const cat = ctx.catalog(it.itemId);
    if (!cat || !['desk', 'table', 'storage'].includes(cat.category) || cat.placeOn !== 'floor')
      continue;
    const cover = itemCover(it, cat);
    if (!cover || !pointInRect(p, cover)) continue;
    if (!best || cat.height > best.height) best = { item: it, height: cat.height };
  }
  return best?.item ?? null;
}

export interface Verdict {
  ok: boolean;
  reason: string | null;
  problems: PlacementCheck['problems'];
  blockedBy: string[];
}

const PRIORITY: readonly PlacementProblem[] = [
  'unknown_item',
  'not_placeable',
  'wrong_room',
  'not_parked',
  'outside_room',
  'blocks_connector',
  'blocks_fixture',
  'over_water',
  'blocks_door',
  'overlap',
  'over_opening',
  'not_on_wall',
  'no_surface',
  'bad_position',
  'bad_rotation',
];

const KIND_NAMES: Readonly<Record<string, string>> = {
  work: 'a work room',
  lounge: 'a lounge',
  meeting: 'a meeting room',
  kitchen: 'a kitchen',
  bedroom: 'a bedroom',
  nook: 'a nook',
  hall: 'a hall',
  garage: 'a garage',
  yard: 'the yard',
  living: 'a living room',
  office: 'an office',
  basement: 'a basement',
  bathroom: 'a bathroom',
  game: 'a game room',
  gym: 'a gym',
  lobby: 'a lobby',
  pool: 'the pool area',
  terrace: 'a terrace',
};

const OUTDOOR = new Set(['yard', 'pool', 'terrace']);

export function roomKindsText(kinds: readonly string[]): string {
  const names = [...new Set(kinds.map((k) => KIND_NAMES[k] ?? k))];
  if (names.length <= 1) return names[0] ?? 'another room';
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

export function roomRuleText(kinds: readonly string[]): string {
  return kinds.length > 0 && kinds.every((k) => OUTDOOR.has(k))
    ? `Goes outside, in ${roomKindsText(kinds)}`
    : `Only goes in ${roomKindsText(kinds)}`;
}

// True when an item's footprint is larger than a room's inside in both orientations, or only fits
// turned
export function sizeFit(
  cat: CatalogItem,
  room: BlueprintRoom,
  rot: number,
): 'fits' | 'turn' | 'too_big' {
  const f = cat.footprint;
  if (!f || cat.placeOn !== 'floor') return 'fits';
  const inner = interior(room);
  const w = inner.maxX - inner.minX;
  const d = inner.maxZ - inner.minZ;
  const across = Math.abs(Math.sin(degToYaw(rot))) > 0.5;
  const [iw, id] = across ? [f.d, f.w] : [f.w, f.d];
  if (iw <= w + 1e-9 && id <= d + 1e-9) return 'fits';
  return id <= w + 1e-9 && iw <= d + 1e-9 ? 'turn' : 'too_big';
}

export function reasonText(
  problem: PlacementCheck['problems'][number],
  ctx: PlacementContext,
  nameOf: (uid: string) => string | null,
  item?: PlacedItem,
): string {
  const cat = item ? ctx.catalog(item.itemId) : undefined;
  const room = item ? ctx.rooms.find((r) => r.id === item.roomId) : undefined;
  switch (problem.code) {
    case 'unknown_item':
      return 'Unknown item';
    case 'not_placeable':
      return "This can't be placed in a room";
    case 'wrong_room':
      return cat?.rooms && cat.rooms.length > 0
        ? roomRuleText(cat.rooms)
        : "Doesn't belong in this room";
    case 'outside_room': {
      if (cat && room && item) {
        const fit = sizeFit(cat, room, item.rot);
        if (fit === 'too_big') return 'Too big for this room';
        if (fit === 'turn') return 'Too big this way round: press R to turn it';
      }
      return 'Outside the room';
    }
    case 'blocks_connector': {
      const kind = ctx.connectors.find((c) => c.id === problem.connectorId)?.kind;
      return kind === 'elevator' ? 'Blocks the elevator' : 'Blocks the stairs';
    }
    case 'not_parked':
      return parkingSpotsOf(ctx.blueprint).some((s) => s.size === 'car')
        ? 'Cars park on the driveway or in the garage'
        : 'This house has nowhere to park a car';
    case 'blocks_fixture':
      return 'Something built in stands here';
    case 'over_water':
      return "That is the pool's water";
    case 'blocks_door':
      return 'Blocks the doorway';
    case 'overlap': {
      const name = problem.otherUid ? nameOf(problem.otherUid) : null;
      return name ? `Overlaps the ${name.toLowerCase()}` : 'Overlaps another item';
    }
    case 'over_opening':
      return 'Covers a door or window';
    case 'not_on_wall':
      return 'Needs a wall: move it closer to one';
    case 'no_surface':
      return 'Needs a table, desk or shelf under it';
    case 'bad_position':
    case 'bad_rotation':
      return 'Not on the grid';
  }
}

export const SURFACE_GAP = 0.3;

export function clipProblems(
  item: PlacedItem,
  others: readonly PlacedItem[],
  ctx: PlacementContext,
): PlacementCheck['problems'] {
  const cat = ctx.catalog(item.itemId);
  if (!cat) return [];
  const out: PlacementCheck['problems'] = [];
  if (cat.placeOn === 'floor' && cat.activity !== 'swim') {
    const room = ctx.rooms.find((r) => r.id === item.roomId);
    const cover = itemCover(item, cat);
    if (room?.kind === 'pool' && cover && overWater(cat.id, cover, poolBasin(room.rect)))
      out.push({ code: 'over_water' });
  }
  if (cat.placeOn === 'wall') {
    const room = ctx.rooms.find((r) => r.id === item.roomId);
    const span = (
      it: PlacedItem,
      c: CatalogItem,
    ): { axis: 'x' | 'z'; at: number; lo: number; hi: number; y0: number; y1: number } => {
      const alongX = Math.abs(Math.sin(degToYaw(it.rot))) < 0.5;
      const half = (c.footprint?.w ?? 0.6) / 2;
      const y = it.mountY ?? 1.2;
      return alongX
        ? {
            axis: 'z',
            at: it.z,
            lo: it.x - half,
            hi: it.x + half,
            y0: y,
            y1: y + Math.max(0.1, c.height),
          }
        : {
            axis: 'x',
            at: it.x,
            lo: it.z - half,
            hi: it.z + half,
            y0: y,
            y1: y + Math.max(0.1, c.height),
          };
    };
    const mine = span(item, cat);
    for (const o of others) {
      if (o.uid === item.uid) continue;
      const oc = ctx.catalog(o.itemId);
      if (oc?.placeOn !== 'wall' || !room) continue;
      if (levelOfRoom(ctx, o.roomId) !== levelOfRoom(ctx, item.roomId)) continue;
      const theirs = span(o, oc);
      // the same face of the same wall (two rooms back to back hang on opposite faces)
      if (theirs.axis !== mine.axis || Math.abs(theirs.at - mine.at) > 0.3 || o.rot !== item.rot)
        continue;
      if (
        mine.lo < theirs.hi - 1e-6 &&
        mine.hi > theirs.lo + 1e-6 &&
        mine.y0 < theirs.y1 &&
        mine.y1 > theirs.y0
      )
        out.push({ code: 'overlap', otherUid: o.uid });
    }
  } else if (cat.placeOn === 'surface' && item.on) {
    for (const o of others) {
      if (o.uid === item.uid || o.on !== item.on) continue;
      if (Math.hypot(o.x - item.x, o.z - item.z) < SURFACE_GAP - 1e-6)
        out.push({ code: 'overlap', otherUid: o.uid });
    }
  } else if (cat.placeOn === 'floor' && !cat.walkable && ctx.fixtures?.length) {
    // the house's own dressing (the water tower, a terrace planter, a porch post)
    const level = levelOfRoom(ctx, item.roomId);
    const room = ctx.rooms.find((r) => r.id === item.roomId);
    const box = itemBox(item, cat, room ? roomFloorY(room, level) : levelY(level));
    const hit = box
      ? firstOverlap(
          box,
          ctx.fixtures.filter((f) => f.level === level),
        )
      : null;
    if (hit) out.push({ code: 'overlap' });
  }
  return out;
}

export function fullCheck(
  item: PlacedItem,
  others: readonly PlacedItem[],
  ctx: PlacementContext,
): PlacementCheck {
  const check = checkPlacement(item, others, ctx);
  const extra = clipProblems(item, others, ctx);
  if (extra.length === 0) return check;
  return { ok: false, problems: [...check.problems, ...extra] };
}

export function placementVerdict(
  item: PlacedItem,
  others: readonly PlacedItem[],
  ctx: PlacementContext,
): Verdict {
  const check = fullCheck(item, others, ctx);
  if (check.ok) return { ok: true, reason: null, problems: [], blockedBy: [] };
  const first =
    [...check.problems].sort((a, b) => PRIORITY.indexOf(a.code) - PRIORITY.indexOf(b.code))[0] ??
    check.problems[0]!;
  const byUid = new Map(others.map((o) => [o.uid, o]));
  const nameOf = (uid: string): string | null => {
    const o = byUid.get(uid);
    return o ? (ctx.catalog(o.itemId)?.name ?? null) : null;
  };
  return {
    ok: false,
    reason: reasonText(first, ctx, nameOf, item),
    problems: check.problems,
    blockedBy: check.problems.flatMap((p) => (p.otherUid ? [p.otherUid] : [])),
  };
}

export interface BlockZones {
  doors: Rect[];
  // The stair bodies, landings, elevator aprons and void edges of the level.
  connectors: Rect[];
}

export function blockZones(ctx: PlacementContext, level: number): BlockZones {
  const doors: Rect[] = [];
  for (const d of ctx.doors) {
    const room = ctx.rooms.find((r) => d.rooms.includes(r.id));
    if (!room || levelOfRoom(ctx, room.id) !== level) continue;
    doors.push(...doorClearanceRects(d));
  }
  const connectors: Rect[] = [];
  for (const c of ctx.connectors) connectors.push(...connectorBlockRects(c, level));
  return { doors, connectors };
}

export function itemAtPoint(
  p: Vec2,
  level: number,
  items: readonly PlacedItem[],
  ctx: PlacementContext,
): PlacedItem | null {
  const rank = (cat: CatalogItem | undefined): number =>
    cat?.placeOn === 'surface' ? 0 : cat?.placeOn === 'wall' ? 1 : cat?.walkable ? 3 : 2;
  let best: { item: PlacedItem; rank: number; area: number } | null = null;
  for (const it of items) {
    if (levelOfRoom(ctx, it.roomId) !== level) continue;
    const cat = ctx.catalog(it.itemId);
    const area = clickArea(it, cat);
    // wall items are thin: give them a little reach so they can be picked
    const pad = cat?.placeOn === 'wall' ? 0.2 : 0;
    const hit = pointInRect(p, {
      minX: area.minX - pad,
      maxX: area.maxX + pad,
      minZ: area.minZ - pad,
      maxZ: area.maxZ + pad,
    });
    if (!hit) continue;
    const r = rank(cat);
    const size = (area.maxX - area.minX) * (area.maxZ - area.minZ);
    if (!best || r < best.rank || (r === best.rank && size < best.area))
      best = { item: it, rank: r, area: size };
  }
  return best?.item ?? null;
}

export function itemInSight(
  at: (h: number) => Vec2 | null,
  level: number,
  items: readonly PlacedItem[],
  ctx: PlacementContext,
): PlacedItem | null {
  const onLevel = items.filter((it) => levelOfRoom(ctx, it.roomId) === level);
  const byUid = new Map(items.map((it) => [it.uid, it]));
  const reach = (it: PlacedItem): [number, number] => {
    const cat = ctx.catalog(it.itemId);
    const high = cat?.height ?? 0;
    if (cat?.placeOn === 'wall') return [it.mountY ?? 1.2, (it.mountY ?? 1.2) + high];
    const host = it.on ? byUid.get(it.on) : undefined;
    const from = host ? (ctx.catalog(host.itemId)?.height ?? 0) : 0;
    return [from, from + high];
  };
  const tall = onLevel.map((it) => ({ it, r: reach(it) }));
  for (let h = SIGHT_FROM; h > 0.05; h -= SIGHT_STEP) {
    const p = at(h);
    if (!p) continue;
    const hit = itemAtPoint(p, level, tall.filter(({ r }) => h >= r[0] && h <= r[1]).map(({ it }) => it), ctx);
    if (hit) return hit;
  }
  const floor = at(0);
  return floor ? itemAtPoint(floor, level, onLevel, ctx) : null;
}
/** From this height (metres) down, in steps of this */
const SIGHT_FROM = 2.8;
const SIGHT_STEP = 0.1;

export function dependentsOf(uid: string, items: readonly PlacedItem[]): PlacedItem[] {
  return items.filter((i) => i.on === uid);
}

export type { CatalogLookup };
