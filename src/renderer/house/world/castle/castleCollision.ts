// What the first-person player meets at Highmoor Castle, in world metres (the frame is the user's
// lot

import type { Quad, Solid } from '../../player/collisionPlan';
import type { CastlePlan, CastleSolid } from './castlePlan';

export interface LotFrame {
  x: number;
  z: number;
  /** three.js rotation.y of the lot (radians) */
  yaw: number;
}

function toWorld(f: LotFrame, x: number, z: number): { x: number; z: number } {
  const c = Math.cos(f.yaw);
  const s = Math.sin(f.yaw);
  return { x: f.x + x * c + z * s, z: f.z - x * s + z * c };
}

function solidOf(f: LotFrame, s: CastleSolid): Solid {
  const cx = (s.rect.minX + s.rect.maxX) / 2;
  const cz = (s.rect.minZ + s.rect.maxZ) / 2;
  const w = toWorld(f, cx, cz);
  return {
    x: w.x,
    z: w.z,
    hx: (s.rect.maxX - s.rect.minX) / 2,
    hz: (s.rect.maxZ - s.rect.minZ) / 2,
    yaw: f.yaw,
    y0: s.y0,
    y1: s.y1,
    tag: s.what.startsWith('fixture') ? 'furniture' : 'fence',
  };
}

/** The always-solid boxes */
export function castleSolids(plan: CastlePlan, f: LotFrame): Solid[] {
  return plan.solids.map((s) => solidOf(f, s));
}

export function castleGateSolids(plan: CastlePlan, f: LotFrame): { id: string; solid: Solid }[] {
  return plan.gateSolids.map((s, i) => ({
    id: `castle-gate:${i}`,
    solid: { ...solidOf(f, s), tag: 'wall' },
  }));
}

export function castleQuads(plan: CastlePlan, f: LotFrame): Quad[] {
  const b = plan.bridge;
  const a = toWorld(f, b.x0, b.zOuter);
  const c = toWorld(f, b.x1, b.zHinge);
  return [
    {
      minX: Math.min(a.x, c.x),
      maxX: Math.max(a.x, c.x),
      minZ: Math.min(a.z, c.z),
      maxZ: Math.max(a.z, c.z),
      y: b.y,
      tag: 'deck',
    },
  ];
}

export function castleWinches(
  plan: CastlePlan,
  f: LotFrame,
  level: number,
): { id: string; x: number; z: number; y0: number; y1: number }[] {
  return plan.winches
    .map((w, i) => ({ w, i }))
    .filter(({ w }) => w.level === level)
    .map(({ w, i }) => {
      const p = toWorld(f, w.x, w.z);
      return { id: `castle-winch:${i}`, x: p.x, z: p.z, y0: w.y, y1: w.y + 1.4 };
    });
}
