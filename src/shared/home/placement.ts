import { DOOR_APPROACH_DEPTH, doorApproachRects, levelOfOpening } from './blueprint';

export const DOOR_KEEP_DEPTH = 1.3;
import {
  itemFootprint,
  checkPlacement,
  levelOfRoom,
  type PlacedItem,
  type PlacementContext,
} from './layout';
import { isCar, parkingSpotOf, parkingSpotsOf } from './parking';
import { GRID, rectsOverlap, snap, type Rect } from './geometry';

export interface FindOptions {
  avoid?: readonly Rect[];
  maxRadius?: number;
  rotations?: readonly number[];
  keepDoorways?: boolean;
  accept?: (candidate: PlacedItem) => boolean;
}

export function blocksDoorway(
  item: PlacedItem,
  ctx: PlacementContext,
  depth = DOOR_APPROACH_DEPTH,
): boolean {
  const fp = itemFootprint(item, ctx.catalog(item.itemId));
  if (!fp) return false;
  const level = levelOfRoom(ctx, item.roomId);
  return ctx.doors.some(
    (d) =>
      levelOfOpening(ctx.blueprint, d.id) === level &&
      doorApproachRects(d, depth).some(
        (r) => fp.minX < r.maxX && fp.maxX > r.minX && fp.minZ < r.maxZ && fp.maxZ > r.minZ,
      ),
  );
}

// The rotation a wall item gets on each wall of its room (it faces into the room).
export function wallRot(side: 'minX' | 'maxX' | 'minZ' | 'maxZ'): number {
  return side === 'minX' ? 90 : side === 'maxX' ? 270 : side === 'minZ' ? 0 : 180;
}

export function findPlacement(
  item: PlacedItem,
  others: readonly PlacedItem[],
  ctx: PlacementContext,
  opts: FindOptions = {},
): PlacedItem | null {
  const cat = ctx.catalog(item.itemId);
  // a car goes to the nearest free parking spot, whichever room it is in, or nowhere
  if (cat && isCar(cat)) {
    const spots = parkingSpotsOf(ctx.blueprint).filter((s) => s.size === 'car');
    const free = spots.filter(
      (s) => !others.some((o) => parkingSpotOf(o, ctx.catalog(o.itemId), [s]) !== null),
    );
    for (const s of free
      .map((s) => ({ s, d: Math.hypot(s.x - item.x, s.z - item.z) }))
      .sort((a, b) => a.d - b.d)) {
      const at = { ...item, roomId: s.s.roomId, x: snap(s.s.x), z: snap(s.s.z), rot: s.s.rot };
      if (checkPlacement(at, others, ctx).ok) return at;
    }
    return null;
  }
  const room = ctx.rooms.find((r) => r.id === item.roomId);
  if (!cat || !room || cat.placeOn === 'none') return null;
  const avoid = opts.avoid ?? [];
  const keepDoorways = opts.keepDoorways ?? true;
  const legal = (candidate: PlacedItem): boolean => {
    if (!checkPlacement(candidate, others, ctx).ok) return false;
    const fp = itemFootprint(candidate, cat);
    return !(fp && avoid.some((a) => rectsOverlap(a, fp))) && (opts.accept?.(candidate) ?? true);
  };
  const accept = (candidate: PlacedItem): boolean =>
    legal(candidate) && !(keepDoorways && blocksDoorway(candidate, ctx));
  const rots = opts.rotations ?? [
    ...new Set([item.rot, (item.rot + 90) % 360, (item.rot + 180) % 360, (item.rot + 270) % 360]),
  ];

  if (cat.placeOn === 'surface') return accept(item) ? item : null;

  const ix = snap(item.x);
  const iz = snap(item.z);
  const candidates: { x: number; z: number; rot?: number; d: number }[] = [];
  if (cat.placeOn === 'wall') {
    const r = room.rect;
    const along = (a: number, b: number): number[] => {
      const out: number[] = [];
      for (let v = Math.ceil(a / GRID) * GRID; v <= b + 1e-9; v += GRID) out.push(v);
      return out;
    };
    for (const z of along(r.minZ, r.maxZ)) {
      candidates.push({ x: r.minX, z, rot: wallRot('minX'), d: Math.hypot(r.minX - ix, z - iz) });
      candidates.push({ x: r.maxX, z, rot: wallRot('maxX'), d: Math.hypot(r.maxX - ix, z - iz) });
    }
    for (const x of along(r.minX, r.maxX)) {
      candidates.push({ x, z: r.minZ, rot: wallRot('minZ'), d: Math.hypot(x - ix, r.minZ - iz) });
      candidates.push({ x, z: r.maxZ, rot: wallRot('maxZ'), d: Math.hypot(x - ix, r.maxZ - iz) });
    }
  } else {
    const radius = opts.maxRadius ?? 6;
    const steps = Math.ceil(radius / GRID);
    const r = room.rect;
    for (let dx = -steps; dx <= steps; dx++) {
      for (let dz = -steps; dz <= steps; dz++) {
        const x = ix + dx * GRID;
        const z = iz + dz * GRID;
        if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;
        candidates.push({ x, z, d: Math.hypot(dx, dz) });
      }
    }
  }
  candidates.sort((a, b) => a.d - b.d);
  for (const ok of keepDoorways ? [accept, legal] : [legal]) {
    for (const c of candidates) {
      for (const rot of c.rot !== undefined ? [c.rot] : rots) {
        const candidate: PlacedItem = { ...item, x: c.x, z: c.z, rot };
        if (ok(candidate)) return candidate;
      }
    }
  }
  return null;
}
