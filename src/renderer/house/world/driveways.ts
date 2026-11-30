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
  depth: number;
  car: boolean;
  oa: number;
  ob: number;
}

// The widest opening cut in the frontage for a drive (m): a double drive.
export const MAX_DRIVE_OPENING = 6;
const WIDE_DRIVE = 7;

export function driveCorridors(bp: Pick<Blueprint, 'driveways'>): DriveCorridor[] {
  const spots = [...drivewaysOf(bp)]
    .map((d) => ({ a: d.rect.minX, b: d.rect.maxX, depth: d.rect.maxZ, car: d.size === 'car' }))
    .sort((p, q) => p.a - q.a);
  const out: DriveCorridor[] = [];
  for (const s of spots) {
    const last = out[out.length - 1];
    if (last && s.a <= last.b + 0.8) {
      last.b = Math.max(last.b, s.b);
      last.depth = Math.max(last.depth, s.depth);
      last.car = last.car || s.car;
    } else out.push({ ...s, oa: s.a, ob: s.b });
  }
  for (const c of out)
    if (c.car && c.b - c.a > WIDE_DRIVE) {
      const mid = (c.a + c.b) / 2;
      c.oa = mid - MAX_DRIVE_OPENING / 2;
      c.ob = mid + MAX_DRIVE_OPENING / 2;
    } else {
      c.oa = c.a;
      c.ob = c.b;
    }
  return out;
}

export function corridorRect(c: DriveCorridor, pad = 0.15): Rect {
  return { minX: c.a - pad, maxX: c.b + pad, minZ: KERB_Z, maxZ: c.depth };
}

function halfLength(id: string, sx = 1): number | null {
  switch (id) {
    case 'fence200':
      return 1;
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

/** Open the frontage across each corridor, pave the drives to the kerb */
export function cutDriveways(
  g: Grounds,
  bp: Pick<Blueprint, 'driveways'>,
  style: string,
): DriveCorridor[] {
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
    } else if (style === 'cottage' || style === 'house') {
      for (const x of sides) g.mod('street', 'fencePost', x, 0.2);
    }
    // the paving over the sidewalk to the kerb (5 mm proud of the sidewalk
    if (d.car) {
      const n = Math.max(1, Math.round((d.ob - d.oa) / 3));
      const w = (d.ob - d.oa) / n;
      for (let i = 0; i < n; i++)
        g.mod('street', 'driveway3', d.oa + w * (i + 0.5), KERB_Z + 1.5, 0, {
          y: 0.006,
          scale: { x: w / 3, y: 1, z: 1 },
        });
      // a long row of bays behind one lane: the lane runs on into a cobbled apron along the front
      // of every bay
      if (d.oa > d.a + 0.05 || d.ob < d.b - 0.05) {
        const m = Math.max(1, Math.round((d.b - d.a) / 3));
        const aw = (d.b - d.a) / m;
        for (let i = 0; i < m; i++)
          g.mod('street', 'driveway3', d.a + aw * (i + 0.5), 0.35, 0, {
            y: 0.006,
            scale: { x: aw / 3, y: 1, z: 0.1 },
          });
      }
    } else {
      const cx = (d.a + d.b) / 2;
      for (let z = KERB_Z + 0.5; z < 0.9; z += 1)
        g.mod('street', 'pathSlab100', cx, z, 0, { y: 0.004 });
    }
    g.pathRect(d.a, d.b, KERB_Z, Math.max(0.9, d.depth));
  }
  // the user's kerb, its curb cuts at the car drives (the kit's cut is 3 m
  const cuts: [number, number][] = [];
  for (const d of drives)
    if (d.car) {
      const n = Math.max(1, Math.round((d.ob - d.oa) / 3));
      const c = (d.oa + d.ob) / 2;
      cuts.push([c - 1.5 * n, c + 1.5 * n]);
      for (let i = 0; i < n; i++)
        g.mod('street', 'curbRamp3', c - 1.5 * n + 1.5 + 3 * i, KERB_Z + CURB_IN, 270);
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
