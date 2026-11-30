// Climbing a ladder (Crew House first person), the pure parts

import type { LadderSpec } from './collisionPlan';

export const CLIMB_SPEED = 1.7;
export const MOUNT_REACH = 0.55;
export const TOP_REACH = 0.75;
/** How straight at the ladder the walk has to be (cosine of the angle) */
const TOWARD = 0.5;

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

export function ladderFacing(l: Pick<LadderSpec, 'yaw'>): { x: number; z: number } {
  return { x: Math.sin(l.yaw), z: Math.cos(l.yaw) };
}

export interface Mount {
  ladder: LadderSpec;
  /** the feet's height on the ladder to start from */
  y: number;
  from: 'bottom' | 'top';
}

export function findMount(
  ladders: readonly LadderSpec[],
  feet: Point3,
  wish: { x: number; z: number },
): Mount | null {
  if (Math.hypot(wish.x, wish.z) < 0.5) return null;
  let best: Mount | null = null;
  let bestD = Infinity;
  for (const l of ladders) {
    const f = ladderFacing(l);
    const toward = wish.x * f.x + wish.z * f.z;
    const rx = feet.x - l.x;
    const rz = feet.z - l.z;
    // from the floor or mid-air in front of it, walking into the rungs
    const along = rx * f.x + rz * f.z;
    const side = Math.abs(-rx * f.z + rz * f.x);
    if (
      toward > TOWARD &&
      along >= -MOUNT_REACH &&
      along <= 0.2 &&
      side <= l.halfWidth + 0.15 &&
      feet.y >= l.bottomY - 0.4 &&
      feet.y <= l.topY - 0.25
    ) {
      const d = Math.abs(along);
      if (d < bestD) {
        bestD = d;
        best = { ladder: l, y: Math.max(l.bottomY, feet.y), from: 'bottom' };
      }
    }
    // from the platform at the top, walking back over the edge toward the ladder
    const e = l.exit;
    if (e && Math.abs(feet.y - e.y) < 0.35) {
      const ex = l.x - e.x;
      const ez = l.z - e.z;
      const len = Math.hypot(ex, ez) || 1;
      const back = (wish.x * ex + wish.z * ez) / len;
      const d = Math.hypot(feet.x - e.x, feet.z - e.z);
      if (back > TOWARD && d <= TOP_REACH && d < bestD) {
        bestD = d;
        best = { ladder: l, y: l.topY, from: 'top' };
      }
    }
  }
  return best;
}

export interface ClimbResult {
  y: number;
  off: 'top' | 'bottom' | null;
}

export function climbStep(
  l: Pick<LadderSpec, 'bottomY' | 'topY' | 'exit'>,
  y: number,
  dir: number,
  dt: number,
  speed = CLIMB_SPEED,
): ClimbResult {
  let ny = y + Math.sign(dir) * speed * dt;
  let off: ClimbResult['off'] = null;
  if (ny >= l.topY) {
    ny = l.topY;
    if (dir > 0 && l.exit) off = 'top';
  }
  if (ny <= l.bottomY) {
    ny = l.bottomY;
    if (dir < 0) off = 'bottom';
  }
  return { y: ny, off };
}

// Where the climber's feet are on the ladder at height `y` (on the line, in front of the rungs).
export function climbPoint(l: Pick<LadderSpec, 'x' | 'z'>, y: number): Point3 {
  return { x: l.x, y, z: l.z };
}
