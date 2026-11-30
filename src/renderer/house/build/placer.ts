// The Placer's rules (Crew House C8): where a ghost goes for the cursor, and whether it may stay
// there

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
  rectAround,
  rotateY,
  snap,
  type Rect,
  type Vec2,
} from '@shared/home/geometry';
import {
  checkPlacement,
  interior,
  levelOfRoom,
  type CatalogLookup,
  type PlacedItem,
  type PlacementCheck,
  type PlacementContext,
  type PlacementProblem,
} from '@shared/home/layout';
import { wallRot } from '@shared/home/placement';

export function nextRotation(rot: number, fine: boolean): number {
  const step = fine ? ROTATION_STEP_DEG : 90;
  return (((Math.round((rot + step) / ROTATION_STEP_DEG) * ROTATION_STEP_DEG) % 360) + 360) % 360;
}

// The floor area an item covers (a rug's too), turned by its rotation; null without a footprint.
export function itemCover(item: PlacedItem, cat: CatalogItem | undefined): Rect | null {
  if (!cat?.footprint) return null;
  const f = cat.footprint;
  const yaw = degToYaw(item.rot);
  const o = rotateY(f.dx ?? 0, f.dz ?? 0, yaw);
  return rectAround(item.x + o.x, item.z + o.z, f.w, f.d, yaw);
}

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
  at: Vec2;
  level: number;
  mountY?: number;
}

// Push a floor item's origin by whole grid steps until its cover lies inside the room (when it can
// fit at all).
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

/** How far a wall item reaches for a wall (metres): nearer than this and the ghost hangs on the wall */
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
  return pushInside(base, cat, room);
}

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
  'outside_room',
  'blocks_connector',
  'blocks_door',
  'overlap',
  'over_opening',
  'not_on_wall',
  'no_surface',
  'bad_position',
  'bad_rotation',
];

export function reasonText(
  problem: PlacementCheck['problems'][number],
  ctx: PlacementContext,
  nameOf: (uid: string) => string | null,
): string {
  switch (problem.code) {
    case 'unknown_item':
      return 'Unknown item';
    case 'not_placeable':
      return "This can't be placed in a room";
    case 'wrong_room':
      return "Doesn't belong in this room";
    case 'outside_room':
      return 'Outside the room';
    case 'blocks_connector': {
      const kind = ctx.connectors.find((c) => c.id === problem.connectorId)?.kind;
      return kind === 'elevator' ? 'Blocks the elevator' : 'Blocks the stairs';
    }
    case 'blocks_door':
      return 'Too close to the door';
    case 'overlap': {
      const name = problem.otherUid ? nameOf(problem.otherUid) : null;
      return name ? `Overlaps the ${name.toLowerCase()}` : 'Overlaps another item';
    }
    case 'over_opening':
      return 'Covers a door or window';
    case 'not_on_wall':
      return 'Hang this on a wall';
    case 'no_surface':
      return 'Needs a desk, table or shelf under it';
    case 'bad_position':
    case 'bad_rotation':
      return 'Not on the grid';
  }
}

export function placementVerdict(
  item: PlacedItem,
  others: readonly PlacedItem[],
  ctx: PlacementContext,
): Verdict {
  const check = checkPlacement(item, others, ctx);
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
    reason: reasonText(first, ctx, nameOf),
    problems: check.problems,
    blockedBy: check.problems.flatMap((p) => (p.otherUid ? [p.otherUid] : [])),
  };
}

export interface BlockZones {
  /** The door clearances of the level (no furniture here) */
  doors: Rect[];
  /** The stair bodies, landings, elevator aprons and void edges of the level */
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

// The item the cursor is over on a level (surface items first, then wall items, furniture, rugs),
// or null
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

export function dependentsOf(uid: string, items: readonly PlacedItem[]): PlacedItem[] {
  return items.filter((i) => i.on === uid);
}

export type { CatalogLookup };
