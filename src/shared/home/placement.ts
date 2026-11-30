import { itemFootprint, checkPlacement, type PlacedItem, type PlacementContext } from './layout';
import { GRID, rectsOverlap, snap, type Rect } from './geometry';

export interface FindOptions {
  /** Footprints the item must not touch (reserved desk spots, for decor) */
  avoid?: readonly Rect[];
  // Search radius in metres around the ideal spot (default 6).
  maxRadius?: number;
  rotations?: readonly number[];
}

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
  const room = ctx.rooms.find((r) => r.id === item.roomId);
  if (!cat || !room || cat.placeOn === 'none') return null;
  const avoid = opts.avoid ?? [];
  const accept = (candidate: PlacedItem): boolean => {
    if (!checkPlacement(candidate, others, ctx).ok) return false;
    const fp = itemFootprint(candidate, cat);
    return !(fp && avoid.some((a) => rectsOverlap(a, fp)));
  };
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
  for (const c of candidates) {
    for (const rot of c.rot !== undefined ? [c.rot] : rots) {
      const candidate: PlacedItem = { ...item, x: c.x, z: c.z, rot };
      if (accept(candidate)) return candidate;
    }
  }
  return null;
}
