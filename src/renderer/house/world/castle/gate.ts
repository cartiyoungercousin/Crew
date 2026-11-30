// The castle gate's moving and fixed pieces as geometry (CastleSet.ts puts them in the scene)

import { BufferGeometry, Matrix4, Vector3 } from 'three';
import { C } from './CastleFixtures';
import type { BridgePlan } from './castlePlan';
import { PartList } from './geo';

export const RAIL = { inset: 0.06, y: 0.065, height: 0.9 } as const;
export const RAIL_FLAT_AT = 0.3;

export function railFold(bridgeAngle: number): number {
  const t = Math.min(1, Math.max(0, bridgeAngle / RAIL_FLAT_AT));
  return (Math.PI / 2) * (t * t * (3 - 2 * t));
}

export const bridgeLength = (b: BridgePlan): number => b.zHinge - b.zOuter;
export const bridgeWidth = (b: BridgePlan): number => b.x1 - b.x0;

export function deckGeometry(b: BridgePlan): BufferGeometry {
  const L = bridgeLength(b);
  const W = bridgeWidth(b);
  const p = new PartList();
  const n = Math.round(W / 0.25);
  for (let i = 0; i < n; i++) {
    const x = -W / 2 + (i + 0.5) * (W / n);
    p.box(x, -b.thickness / 2, -L / 2, W / n - 0.012, b.thickness, L, i % 2 ? C.oak : C.oakD);
  }
  // (a board behind the joints: nobody sees daylight through the raised deck)
  p.box(0, -b.thickness / 2, -L / 2, W - 0.04, 0.08, L - 0.04, C.oakD);
  // iron straps over the planks and under them
  for (const z of [-0.35, -L / 2, -L + 0.35]) {
    p.box(0, 0.01, z, W - 0.1, 0.03, 0.12, C.iron);
    p.box(0, -b.thickness - 0.002, z, W - 0.1, 0.024, 0.12, C.iron);
  }
  // the chain rings on the deck's far edge
  for (const s of [-1, 1])
    p.torus(s * (W / 2 - 0.3), -b.thickness / 2, -L - 0.02, 0.07, 0.02, C.iron, 0, 0, 10);
  return p.merge() ?? new BufferGeometry();
}

/** One side rail in its own frame: the hinge line at the origin along z, the rail standing up */
export function railGeometry(b: BridgePlan): BufferGeometry {
  const L = bridgeLength(b);
  const p = new PartList();
  const z0 = -0.2;
  const z1 = -L + 0.2;
  const h = RAIL.height - RAIL.y;
  const n = 6;
  for (let k = 0; k <= n; k++) {
    const end = k === 0 || k === n;
    const z = z0 + ((z1 - z0) * k) / n;
    p.box(0, (h - 0.04) / 2, z, 0.05, h - 0.04, end ? 0.09 : 0.05, C.oakD);
  }
  p.box(0, h - 0.035, (z0 + z1) / 2, 0.066, 0.07, z0 - z1 + 0.16, C.oak);
  p.box(0, h * 0.5, (z0 + z1) / 2, 0.034, 0.06, z0 - z1, C.oak);
  return p.merge() ?? new BufferGeometry();
}

export function pivotMatrix(b: BridgePlan, angle: number): Matrix4 {
  return new Matrix4().makeRotationX(angle).setPosition((b.x0 + b.x1) / 2, b.y, b.zHinge);
}

/** A rail's matrix in the pivot's frame (side -1 west, 1 east): it folds in over the deck */
export function railMatrix(b: BridgePlan, side: -1 | 1, angle: number): Matrix4 {
  return new Matrix4()
    .makeRotationZ(side * railFold(angle))
    .setPosition(side * (bridgeWidth(b) / 2 - RAIL.inset), RAIL.y, 0);
}

export function chainRing(b: BridgePlan, side: -1 | 1, angle: number): Vector3 {
  return new Vector3(
    side * (bridgeWidth(b) / 2 - 0.3),
    -b.thickness / 2,
    -bridgeLength(b) - 0.05,
  ).applyMatrix4(pivotMatrix(b, angle));
}

export function surroundGeometry(b: BridgePlan): BufferGeometry {
  const f = b.surround;
  const p = new PartList();
  const cx = (b.x0 + b.x1) / 2;
  const W = bridgeWidth(b);
  const box = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    color: string,
  ): void => p.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, color);
  // the sill: from the hinge to the gate's threshold
  box(b.x0 - 0.01, b.x1 + 0.01, b.y - 0.5, b.y, b.zHinge + 0.012, f.zBack, C.stoneD);
  // the jambs, in courses of long and short stones
  const foot = b.y - 0.5;
  const courses = 8;
  const ch = (f.yHead - foot) / courses;
  for (const s of [-1, 1] as const) {
    const inner = s < 0 ? b.x0 - f.gap : b.x1 + f.gap;
    for (let i = 0; i < courses; i++) {
      const w = f.jamb - (i % 2 ? 0.06 : 0);
      const outer = inner + s * w;
      box(
        Math.min(inner, outer),
        Math.max(inner, outer),
        foot + i * ch,
        foot + (i + 1) * ch - 0.012,
        f.zFront + (i % 2 ? 0.012 : 0),
        f.zBack,
        i % 2 ? C.stone : C.stoneL,
      );
    }
    // (the joints: one core behind the stones)
    const core = inner + s * (f.jamb - 0.09);
    box(
      Math.min(inner + s * 0.012, core),
      Math.max(inner + s * 0.012, core),
      foot,
      f.yHead,
      f.zFront + 0.03,
      f.zBack,
      C.stoneD,
    );
  }
  // the head: blocks across the opening, open where the chains run in, under a moulding
  const x0 = b.x0 - f.gap - f.jamb;
  const x1 = b.x1 + f.gap + f.jamb;
  const top = f.yHead + f.head;
  const slots = [-1, 1].map((s) => cx + s * (W / 2 - 0.3));
  const cuts = [x0, slots[0]! - 0.08, slots[0]! + 0.08, slots[1]! - 0.08, slots[1]! + 0.08, x1];
  for (const [a, c] of [
    [cuts[0]!, cuts[1]!],
    [cuts[4]!, cuts[5]!],
  ] as const)
    box(a, c, f.yHead, top, f.zFront, f.zBack, C.stoneL);
  const mid0 = cuts[2]!;
  const mid1 = cuts[3]!;
  const n = 5;
  for (let i = 0; i < n; i++) {
    const a = mid0 + ((mid1 - mid0) * i) / n;
    const c = mid0 + ((mid1 - mid0) * (i + 1)) / n;
    const key = i === (n - 1) / 2;
    box(
      a + (i ? 0.006 : 0),
      c - (i < n - 1 ? 0.006 : 0),
      f.yHead,
      top,
      f.zFront - (key ? 0.03 : 0),
      f.zBack,
      i % 2 ? C.stone : C.stoneL,
    );
  }
  for (const x of slots) {
    // the slot's dark back, and the iron roller the chain runs over
    box(x - 0.09, x + 0.09, f.yHead + 0.01, top, f.zBack - 0.04, f.zBack, C.soot);
    p.cyl(x, top - 0.14, f.zFront + 0.13, 0.06, 0.06, 0.18, C.iron, 10, 0, 0, Math.PI / 2);
  }
  box(x0 - 0.05, x1 + 0.05, top, top + 0.1, f.zFront - 0.05, f.zBack, C.stone);
  return p.merge() ?? new BufferGeometry();
}
