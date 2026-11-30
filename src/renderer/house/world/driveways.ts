import { drivewaysOf, type Blueprint, LOT } from '@shared/home/blueprint';
import { STREET, lotSetback } from '@shared/house/neighborhood';
import type { Rect } from '@shared/home/geometry';
import type { Grounds } from './grounds';
import type { SidewalkPiece } from './streetPlan';

export const KERB_Z = -(lotSetback(STREET) - STREET.width / 2);
const CURB_IN = 0.075;

export interface DriveCorridor {
  a: number;
  b: number;
  /** The spot's near and far end (lot z) */
  front: number;
  depth: number;
  car: boolean;
  // The opening in the frontage (lot x): the whole corridor.
  oa: number;
  ob: number;
}

export const MAX_DRIVE_OPENING = 7;

export function driveCorridors(bp: Pick<Blueprint, 'driveways'>): DriveCorridor[] {
  const spots = [...drivewaysOf(bp)]
    .map((d) => ({
      a: d.rect.minX,
      b: d.rect.maxX,
      front: d.rect.minZ,
      depth: d.rect.maxZ,
      car: d.size === 'car',
    }))
    .sort((p, q) => p.a - q.a);
  const out: DriveCorridor[] = [];
  for (const s of spots) {
    const last = out[out.length - 1];
    if (last && s.a <= last.b + 0.8 && s.b - last.a <= MAX_DRIVE_OPENING) {
      last.b = Math.max(last.b, s.b);
      last.depth = Math.max(last.depth, s.depth);
      last.car = last.car || s.car;
      last.ob = last.b;
    } else out.push({ ...s, oa: s.a, ob: s.b });
  }
  return out;
}

export function poursDrive(bp: Pick<Blueprint, 'style'>): boolean {
  return bp.style === 'villa' || bp.style === 'castle';
}

export function corridorRect(c: DriveCorridor, pad = 0.15): Rect {
  return { minX: c.a - pad, maxX: c.b + pad, minZ: KERB_Z, maxZ: c.depth };
}

function halfLength(id: string, sx = 1): number | null {
  switch (id) {
    case 'fence200':
      return sx;
    case 'fence100':
      return 0.5;
    case 'fencePost':
      return 0.08;
    case 'fenceGate100':
      return 0.46;
    case 'hedge200':
      return 1.01 * sx;
    case 'hedge100':
      return 0.51 * sx;
    default:
      return null;
  }
}

export function cutDriveways(g: Grounds, bp: Pick<Blueprint, 'driveways'>): DriveCorridor[] {
  // (a bike's pad has a way out of its own too, as wide as the pad
  const drives = driveCorridors(bp);
  const toLot = (x: number, z: number): { x: number; z: number } => g.toLot(x, z);
  const crosses = (lx: number, h: number, lz: number): DriveCorridor | null => {
    if (lz > 1.5) return null;
    return drives.find((d) => lx + h > d.oa - 0.1 && lx - h < d.ob + 0.1) ?? null;
  };
  // the frontage pieces across a drive go (fence pieces, posts, hedges; their collision boxes too)
  const keep = (m: { id: string; x: number; z: number; scale?: { x: number } }): boolean => {
    const h = halfLength(m.id, m.scale?.x ?? 1);
    if (h === null) return true;
    const p = toLot(m.x, m.z);
    return crosses(p.x, h, p.z) === null;
  };
  g.filterModules(keep);
  g.filterSolids(keep);
  const stone = g.kit.some((k) => k.kind === 'railing');
  for (const d of drives) {
    const sides = [d.oa - 0.25, d.ob + 0.25].filter((x) => x > 0.2 && x < LOT.w - 0.2);
    // (first the lamps, piers and pools in the way go
    g.dropKit((x, z) => {
      const p = toLot(x, z);
      return p.x > d.oa - 0.3 && p.x < d.ob + 0.3 && p.z < d.depth && p.z > KERB_Z - 0.5;
    });
    if (stone) {
      g.splitRailings(d.oa - 0.45, d.ob + 0.45);
      for (const x of sides) g.pier(x, 0.2, true);
    }
    // the paving over the sidewalk to the kerb (5 mm proud of the sidewalk
    {
      const n = Math.max(1, Math.round((d.ob - d.oa) / 3));
      const w = (d.ob - d.oa) / n;
      for (let i = 0; i < n; i++)
        g.mod('street', 'driveway3', d.oa + w * (i + 0.5), KERB_Z + 1.5, 0, {
          y: 0.006,
          scale: { x: w / 3, y: 1, z: 1 },
        });
    }
    // a bike's pad lies back in the garden: the drive runs on to it
    if (!d.car && d.front > 0)
      g.mod('street', 'driveway3', (d.oa + d.ob) / 2, d.front / 2, 0, {
        scale: { x: (d.ob - d.oa) / 3, y: 1, z: d.front / 3 },
      });
    g.pathRect(d.a, d.b, KERB_Z, Math.max(0.9, d.depth));
  }
  // the user's kerb, its curb cuts at the car drives (the kit's cut is 3 m
  const cuts: [number, number][] = [];
  for (const d of drives) {
    const n = Math.max(1, Math.round((d.ob - d.oa) / 3));
    const w = (d.ob - d.oa) / n;
    cuts.push([d.oa, d.ob]);
    for (let i = 0; i < n; i++)
      g.mod('street', 'curbRamp3', d.oa + w * (i + 0.5), KERB_Z + CURB_IN, 270, {
        scale: { x: 1, y: 1, z: w / 3 },
      });
  }
  let x = 0;
  for (const [a, b] of [...cuts, [LOT.w, LOT.w] as [number, number]]) {
    while (a - x > 0.05) {
      const len = Math.min(2, a - x);
      g.mod('street', 'curb2', x + len / 2, KERB_Z + CURB_IN, 270, {
        scale: { x: 1, y: 1, z: len / 2 },
      });
      x += len;
    }
    x = Math.max(x, b);
  }
  return drives;
}

export function placeSidewalk(
  g: Grounds,
  pieces: readonly SidewalkPiece[],
  drives: readonly DriveCorridor[],
  gateX = LOT.w / 2,
): { x: number; z: number }[] {
  const lamps: { x: number; z: number }[] = [];
  const blocked = (x: number, r: number): DriveCorridor | null =>
    drives.find((d) => x + r > d.oa - 0.2 && x - r < d.ob + 0.2) ?? null;
  // a lamp's shift, applied to its pool too (the pool hangs 0.38 m along the street from the post)
  const shift = new Map<number, number>();
  for (const p of pieces) {
    if (p.role !== 'lamp') continue;
    const q = g.toLot(p.x, p.z);
    const d = blocked(q.x, 0.2);
    let x = q.x;
    if (d) {
      const lo = d.oa - 0.6;
      const hi = d.ob + 0.6;
      // the side away from the gate (the path and its lamps are there), unless that side is off the
      // lot
      const away = Math.abs(hi - gateX) >= Math.abs(lo - gateX) ? hi : lo;
      x = away === hi && hi > LOT.w - 0.4 ? lo : away === lo && lo < 0.4 ? hi : away;
      // two drives side by side: past the other one too, to the nearest kerb nobody drives over
      if (blocked(x, 0.2))
        x =
          drives
            .flatMap((c) => [c.oa - 0.6, c.ob + 0.6])
            .filter((c) => c > 0.4 && c < LOT.w - 0.4 && !blocked(c, 0.2))
            .sort((m, n) => Math.abs(m - q.x) - Math.abs(n - q.x))[0] ?? x;
    }
    shift.set(Math.round(p.x * 100), x - q.x);
    g.mod('street', p.id, x, q.z, p.yaw);
    const w = g.toWorldPoint(x, q.z);
    lamps.push(w);
  }
  for (const p of pieces) {
    if (p.role === 'lamp') continue;
    const q = g.toLot(p.x, p.z);
    if (p.role === 'light-pool') {
      // the lamp it belongs to is 0.38 m along the street
      let dx = 0;
      for (const [k, v] of shift) if (Math.abs(k / 100 - p.x) < 0.5) dx = v;
      g.mod('street', p.id, q.x + dx, q.z, p.yaw);
      continue;
    }
    if (blocked(q.x, 0.4)) continue;
    g.mod('street', p.id, q.x, q.z, p.yaw);
  }
  return lamps;
}
