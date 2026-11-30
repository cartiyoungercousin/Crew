// Soap bubbles (Crew House, pure, tested): the bubble wand's stream.

import type { BallRay } from './ballPhysics';

export interface Bubble {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  age: number;
  life: number;
  phase: number;
}

export const MAX_BUBBLES = 40;
// Seconds between bubbles while the wand is held.
export const BLOW_EVERY = 0.11;
const SINK = 0.16;
const DRAG = 1.5;

export function blowBubble(
  from: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  rand: () => number,
  big = false,
): Bubble {
  const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
  const speed = big ? 1.1 + rand() * 0.3 : 1.3 + rand() * 1.1;
  const spread = big ? 0.08 : 0.32;
  const sx = (rand() - 0.5) * spread;
  const sy = (rand() - 0.3) * spread;
  const sz = (rand() - 0.5) * spread;
  return {
    x: from.x,
    y: from.y,
    z: from.z,
    vx: (dir.x / len + sx) * speed,
    vy: (dir.y / len + sy + 0.12) * speed,
    vz: (dir.z / len + sz) * speed,
    r: big ? 0.16 + rand() * 0.05 : 0.035 + rand() * 0.06,
    age: 0,
    life: big ? 9 + rand() * 5 : 4 + rand() * 5,
    phase: rand() * Math.PI * 2,
  };
}

export function stepBubble(b: Bubble, dt: number, ray: BallRay): 'pop' | null {
  const h = Math.min(dt, 0.1);
  b.age += h;
  if (b.age >= b.life) return 'pop';
  const k = Math.exp(-DRAG * h);
  b.vx *= k;
  b.vz *= k;
  b.vy = b.vy * k - SINK * h;
  // its own little breeze: a slow swirl, different for every bubble
  const t = b.age + b.phase;
  b.vx += Math.sin(t * 1.3) * 0.12 * h;
  b.vz += Math.cos(t * 1.1) * 0.12 * h;
  b.vy += Math.sin(t * 2.1) * 0.05 * h;
  const mx = b.vx * h;
  const my = b.vy * h;
  const mz = b.vz * h;
  const len = Math.hypot(mx, my, mz);
  if (len > 1e-7) {
    const hit = ray(b.x, b.y, b.z, mx / len, my / len, mz / len, len + b.r);
    if (hit && hit.t <= len + b.r) {
      b.x += (mx / len) * Math.max(0, hit.t - b.r);
      b.y += (my / len) * Math.max(0, hit.t - b.r);
      b.z += (mz / len) * Math.max(0, hit.t - b.r);
      return 'pop';
    }
  }
  b.x += mx;
  b.y += my;
  b.z += mz;
  return null;
}

export function wobble(b: Bubble): [number, number, number] {
  const sp = Math.min(1, Math.hypot(b.vx, b.vy, b.vz) / 2);
  const a = 0.04 + 0.08 * sp;
  const t = b.age * 9 + b.phase;
  return [1 + Math.sin(t) * a, 1 - Math.sin(t) * a, 1 + Math.cos(t * 0.8) * a * 0.6];
}
