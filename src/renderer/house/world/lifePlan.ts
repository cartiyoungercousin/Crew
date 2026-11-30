// The lived-in layer of the user's lot (Crew House detail pass)

import { LOT, type Blueprint } from '@shared/home/blueprint';
import type { Rect } from '@shared/home/geometry';
import { degToYaw } from '@shared/home/geometry';
import { seeded } from '@shared/house/neighborhood';
import type { Grounds, Style } from './grounds';
import type { PorchPlan } from './plan';

// A grass tuft, a wildflower or a fallen leaf on the lawn (world metres; s its scale, c a palette
// index)
export interface LawnSprig {
  x: number;
  z: number;
  s: number;
  yaw: number;
  c: number;
}

export type LifeProp =
  | { kind: 'washing'; x: number; z: number; yaw: number; len: number; seed: number }
  | { kind: 'bins'; x: number; z: number; yaw: number; n: number }
  | { kind: 'bike'; x: number; z: number; yaw: number; c: number }
  | { kind: 'tools'; x: number; z: number; yaw: number }
  | { kind: 'barrow'; x: number; z: number; yaw: number }
  | { kind: 'cat'; x: number; y: number; z: number; yaw: number; c: number }
  /** A hanging basket of flowers on a chain from `top` (absolute y) */
  | { kind: 'basket'; x: number; z: number; top: number; c: number };

export interface LifePlan {
  tufts: LawnSprig[];
  flowers: LawnSprig[];
  leaves: LawnSprig[];
  props: LifeProp[];
}

export const FLOWER_COLORS = ['#F6C453', '#F28B82', '#FFFFFF', '#C7A3E0', '#9CC8E8', '#F7A8C4'];
export const LEAF_COLORS = ['#E8963E', '#D9673B', '#F0C052', '#B8553A', '#C98B45'];
export const BIKE_COLORS = ['#3F8F86', '#E06C5A', '#4E6FAF', '#E8B04A', '#7C5BA6'];
export const CAT_COLORS = ['#3A3436', '#E89A4F', '#F2EDE4', '#8A8580', '#C9A27A'];

export const MAX_TUFTS = 2600;
const MAX_LEAVES = 700;

const STYLES_WITH_LAUNDRY: ReadonlySet<Style> = new Set(['cottage', 'house']);

function bounds(rects: readonly Rect[]): Rect {
  return {
    minX: Math.min(...rects.map((r) => r.minX)),
    maxX: Math.max(...rects.map((r) => r.maxX)),
    minZ: Math.min(...rects.map((r) => r.minZ)),
    maxZ: Math.max(...rects.map((r) => r.maxZ)),
  };
}

// How far a lot point is from the house (0 inside it).
export function houseDistance(x: number, z: number, footprint: readonly Rect[]): number {
  let best = Infinity;
  for (const r of footprint) {
    const dx = Math.max(r.minX - x, 0, x - r.maxX);
    const dz = Math.max(r.minZ - z, 0, z - r.maxZ);
    best = Math.min(best, Math.hypot(dx, dz));
  }
  return best;
}

export interface LifeInput {
  blueprint: Pick<Blueprint, 'tier' | 'style'>;
  footprint: readonly Rect[];
  porch: PorchPlan | null;
  // The trees on and round the lot (world metres): autumn's leaves fall under them.
  trees: readonly { x: number; z: number }[];
}

export function lotLife(g: Grounds, input: LifeInput): LifePlan {
  const style = input.blueprint.style as Style;
  const rnd = seeded(`life|${g.lot.id}|${input.blueprint.tier}`);
  const footprint = input.footprint;
  const fp = footprint.length ? bounds(footprint) : { minX: 15, maxX: 25, minZ: 6, maxZ: 18 };
  const lotYaw = g.lot.yaw;
  const W = (x: number, z: number): { x: number; z: number } => g.toWorldPoint(x, z);
  const yawOf = (deg: number): number => degToYaw(lotYaw + deg);
  const inBlocked = (x: number, z: number): boolean =>
    g.blocked.some((b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ);
  // Clear along a run of points (a piece's length) in the lot's frame.
  const runClear = (x: number, z: number, alongX: boolean, half: number, r: number): boolean => {
    for (let u = -half; u <= half + 1e-6; u += Math.max(0.3, r)) {
      const px = alongX ? x + u : x;
      const pz = alongX ? z : z + u;
      if (!g.clear(px, pz, r)) return false;
      if (px < 0.4 || px > LOT.w - 0.4 || pz < 0.6 || pz > LOT.d - 0.3) return false;
    }
    return true;
  };
  const takeRun = (x: number, z: number, alongX: boolean, half: number, r: number): void => {
    for (let u = -half; u <= half + 1e-6; u += 0.5)
      g.take(alongX ? x + u : x, alongX ? z : z + u, r);
  };
  const props: LifeProp[] = [];
  const castle = style === 'castle';

  // ---- the washing line
  if (STYLES_WITH_LAUNDRY.has(style)) {
    const len = 4.2;
    const start = rnd();
    outer: for (let z = LOT.d - 3.2; z >= fp.maxZ + 3.5; z -= 0.5)
      for (let k = 0; k < 12; k++) {
        const x = 4 + ((start + k / 12) % 1) * (LOT.w - 8);
        if (!runClear(x, z, true, len / 2 + 0.2, 0.75)) continue;
        const w = W(x, z);
        props.push({
          kind: 'washing',
          x: w.x,
          z: w.z,
          yaw: yawOf(0),
          len,
          seed: 1 + Math.floor(rnd() * 1e6),
        });
        takeRun(x, z, true, len / 2, 0.8);
        g.solid('fencePost', x - len / 2, z);
        g.solid('fencePost', x + len / 2, z);
        break outer;
      }
  }

  // ---- the bins and the bike
  const sides = rnd() < 0.5 ? [0.85, LOT.w - 0.85] : [LOT.w - 0.85, 0.85];
  if (!castle) {
    const sx = sides[0] as number;
    for (let z = fp.minZ + 0.8; z <= fp.minZ + 7; z += 0.5) {
      // a passage to the house stays open: the side strip must be wide enough for the bins and a
      // person beside them
      if (houseDistance(sx, z, footprint) < 2.2) continue;
      if (!runClear(sx, z, false, 1.0, 0.45)) continue;
      const w = W(sx, z);
      const n = 2 + Math.floor(rnd() * 2);
      props.push({ kind: 'bins', x: w.x, z: w.z, yaw: yawOf(90), n });
      takeRun(sx, z, false, 1.0, 0.55);
      g.solid('hedge200', sx, z, 90);
      // the cat asleep on a lid
      if (rnd() < 0.85) {
        const off = (Math.floor(rnd() * n) - (n - 1) / 2) * 0.66;
        const c = W(sx, z + off);
        props.push({
          kind: 'cat',
          x: c.x,
          y: 1.0,
          z: c.z,
          yaw: yawOf(rnd() * 360),
          c: Math.floor(rnd() * CAT_COLORS.length),
        });
      }
      break;
    }
    const bx = (sides[1] as number) < LOT.w / 2 ? 0.75 : LOT.w - 0.75;
    for (let z = fp.minZ + 1.5; z <= fp.maxZ - 1; z += 0.5) {
      if (houseDistance(bx, z, footprint) < 2.0) continue;
      if (!runClear(bx, z, false, 0.9, 0.42)) continue;
      const w = W(bx, z);
      props.push({
        kind: 'bike',
        x: w.x,
        z: w.z,
        yaw: yawOf(bx < LOT.w / 2 ? 90 : 270),
        c: Math.floor(rnd() * BIKE_COLORS.length),
      });
      takeRun(bx, z, false, 0.9, 0.5);
      g.solid('hedge200', bx, z, 90);
      break;
    }
  }

  {
    const start = rnd();
    for (let k = 0; k < 16; k++) {
      const x = 2 + ((start + k / 16) % 1) * (LOT.w - 4);
      const z = LOT.d - 0.55;
      if (!g.clear(x, z, 0.45)) continue;
      const w = W(x, z);
      props.push({ kind: 'tools', x: w.x, z: w.z, yaw: yawOf(0) });
      g.take(x, z, 0.6);
      break;
    }
    for (let k = 0; k < 16; k++) {
      const x = 3 + ((start + 0.5 + k / 16) % 1) * (LOT.w - 6);
      const z = LOT.d - 2.4 - rnd() * 1.5;
      if (houseDistance(x, z, footprint) < 3) continue;
      if (!runClear(x, z, true, 0.6, 0.55)) continue;
      const w = W(x, z);
      props.push({ kind: 'barrow', x: w.x, z: w.z, yaw: yawOf(rnd() < 0.5 ? 12 : 168) });
      takeRun(x, z, true, 0.6, 0.6);
      g.solid('hedge100', x, z, 0);
      break;
    }
  }

  const porch = input.porch;
  if (porch && STYLES_WITH_LAUNDRY.has(style)) {
    const c = Math.floor(rnd() * FLOWER_COLORS.length);
    for (const x of [porch.x0 + 0.5, porch.x1 - 0.5]) {
      const w = W(x, porch.zFront + 0.28);
      props.push({ kind: 'basket', x: w.x, z: w.z, top: style === 'cottage' ? 2.75 : 3.0, c });
    }
  }

  const tufts: LawnSprig[] = [];
  // a mown lawn with long grass where the mower misses
  const step = 0.7;
  for (let z = 0.9; z < LOT.d - 0.3 && tufts.length < MAX_TUFTS; z += step)
    for (let x = 0.5; x < LOT.w - 0.3 && tufts.length < MAX_TUFTS; x += step) {
      const px = Math.min(LOT.w - 0.25, Math.max(0.25, x + (rnd() - 0.5) * step));
      const pz = Math.min(LOT.d - 0.25, Math.max(0.4, z + (rnd() - 0.5) * step));
      const edge = Math.min(px, LOT.w - px, LOT.d - pz, pz);
      const lush = edge < 2.2 || houseDistance(px, pz, footprint) < 1.4;
      const keep = rnd();
      if (!lush && keep > 0.3) continue;
      if (!g.clear(px, pz, 0.12)) continue;
      const w = W(px, pz);
      const s = lush ? 0.85 + rnd() * 0.6 : 0.5 + rnd() * 0.45;
      tufts.push({ x: w.x, z: w.z, s, yaw: rnd() * Math.PI * 2, c: 0 });
    }
  const flowers: LawnSprig[] = [];
  for (let k = 0, tries = 0; k < 30 && tries < 300; tries++) {
    // clumps favour the edges (along the fences), where a mower misses
    const edge = rnd() < 0.6;
    const side = rnd() < 0.5;
    const cx = edge && side ? (rnd() < 0.5 ? 1.2 : LOT.w - 1.2) : 1 + rnd() * (LOT.w - 2);
    const cz = edge && !side ? LOT.d - 1.2 - rnd() * 3 : 1.2 + rnd() * (LOT.d - 2.4);
    if (!g.clear(cx, cz, 0.5)) continue;
    k++;
    const c = Math.floor(rnd() * FLOWER_COLORS.length);
    const n = 5 + Math.floor(rnd() * 8);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * 0.75;
      const px = cx + Math.cos(a) * r;
      const pz = cz + Math.sin(a) * r;
      if (px < 0.25 || px > LOT.w - 0.25 || pz < 0.4 || pz > LOT.d - 0.25) continue;
      if (!g.clear(px, pz, 0.08)) continue;
      const w = W(px, pz);
      flowers.push({ x: w.x, z: w.z, s: 0.75 + rnd() * 0.5, yaw: rnd() * Math.PI * 2, c });
    }
  }
  const leaves: LawnSprig[] = [];
  for (const t of input.trees) {
    const q = g.toLot(t.x, t.z);
    if (q.x < -3 || q.x > LOT.w + 3 || q.z < -3 || q.z > LOT.d + 3) continue;
    for (let i = 0; i < 26 && leaves.length < MAX_LEAVES; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 0.3 + Math.sqrt(rnd()) * 2.6;
      const px = q.x + Math.cos(a) * r;
      const pz = q.z + Math.sin(a) * r;
      if (px < 0.2 || px > LOT.w - 0.2 || pz < 0.3 || pz > LOT.d - 0.2) continue;
      if (inBlocked(px, pz)) continue;
      const w = W(px, pz);
      leaves.push({
        x: w.x,
        z: w.z,
        s: 0.8 + rnd() * 0.5,
        yaw: rnd() * Math.PI * 2,
        c: Math.floor(rnd() * LEAF_COLORS.length),
      });
    }
  }
  return { tufts, flowers, leaves, props };
}
