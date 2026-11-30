// Butterflies over the user's wildflowers (Crew House quality pass)

import type { LawnSprig } from './lifePlan';

export const BUTTERFLY_COLORS = ['#FFFDF6', '#F5E7A0', '#EFAE6A', '#A9C6EE', '#F2BFCB'] as const;

export const MAX_BUTTERFLIES = 5;
const MIN_APART = 3.2;
// One flight-and-rest cycle lasts about this long (s); each butterfly's own speed stretches it.
const CYCLE = 15;
const REST_FROM = 0.72;
const REST_TO = 0.95;
export const FLOWER_TOP = 0.272;

export interface Butterfly {
  ax: number;
  az: number;
  s: number;
  // How far it wanders from it along x and z (m).
  rx: number;
  rz: number;
  // Its own pace (the cycle's speed) and where in the cycle it starts.
  speed: number;
  phase: number;
  /** A palette index into BUTTERFLY_COLORS */
  c: number;
}

export interface ButterflyPose {
  x: number;
  y: number;
  z: number;
  /** The way it faces (radians about y, 0 = +z) */
  yaw: number;
  /** Each wing's lift from flat (radians; the left wing mirrors it) */
  flap: number;
  rest: number;
}

// A small seeded generator (the lawn's own numbers seed it, so the same lawn always gets the same
// butterflies).
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

export function planButterflies(
  flowers: readonly LawnSprig[],
  max: number = MAX_BUTTERFLIES,
): Butterfly[] {
  if (!flowers.length || max <= 0) return [];
  let seed = 2166136261;
  for (const f of flowers) seed = Math.imul(seed ^ Math.round(f.x * 97 + f.z * 31), 16777619);
  const rnd = rng(seed);
  const out: Butterfly[] = [];
  // a handful of tries per butterfly: a flower too near one already taken is passed over
  for (let tries = 0; tries < max * 8 && out.length < max; tries++) {
    const f = flowers[Math.floor(rnd() * flowers.length)] as LawnSprig;
    if (out.some((b) => Math.hypot(b.ax - f.x, b.az - f.z) < MIN_APART)) continue;
    out.push({
      ax: f.x,
      az: f.z,
      s: f.s,
      rx: 0.7 + rnd() * 0.9,
      rz: 0.7 + rnd() * 0.9,
      speed: 0.8 + rnd() * 0.45,
      phase: rnd() * CYCLE,
      c: Math.floor(rnd() * BUTTERFLY_COLORS.length),
    });
  }
  return out;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function flight(b: Butterfly, u: number, out: { x: number; y: number; z: number }): void {
  // two incommensurate loops each way: a wandering path that never quite repeats, plus a quick
  // sideways flutter
  out.x =
    b.ax +
    b.rx * (0.7 * Math.sin(u * 0.53) + 0.3 * Math.sin(u * 1.37 + 1.1)) +
    0.04 * Math.sin(u * 7.3);
  out.z =
    b.az +
    b.rz * (0.7 * Math.cos(u * 0.41 + 0.6) + 0.3 * Math.sin(u * 1.13 + 2.3)) +
    0.04 * Math.cos(u * 6.1);
  out.y = 0.45 + 0.28 * (0.5 + 0.5 * Math.sin(u * 0.77 + 0.4)) + 0.06 * Math.sin(u * 5.2);
}

const _a = { x: 0, y: 0, z: 0 };
const _b = { x: 0, y: 0, z: 0 };

export function butterflyPose(b: Butterfly, t: number, out: ButterflyPose): ButterflyPose {
  const u = t * b.speed + b.phase;
  const f = (((u % CYCLE) + CYCLE) % CYCLE) / CYCLE;
  // settles over a moment, rests, and lifts off again before the cycle wraps (0 at both ends: no
  // jump at the wrap)
  const rest = smooth(REST_FROM - 0.06, REST_FROM, f) * (1 - smooth(REST_TO, 1, f));
  flight(b, u, _a);
  flight(b, u + 0.06, _b);
  const landY = FLOWER_TOP * b.s + 0.012;
  out.x = _a.x + (b.ax - _a.x) * rest;
  out.z = _a.z + (b.az - _a.z) * rest;
  out.y = _a.y + (landY - _a.y) * rest;
  // it faces where it flies
  const flyYaw = Math.atan2(_b.x - _a.x, _b.z - _a.z);
  if (rest <= 0) out.yaw = flyYaw;
  else {
    const landU = u - (f - REST_FROM) * CYCLE;
    flight(b, landU, _a);
    flight(b, landU + 0.06, _b);
    const landYaw = Math.atan2(_b.x - _a.x, _b.z - _a.z);
    let d = landYaw - flyYaw;
    d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    out.yaw = flyYaw + d * rest;
  }
  // in the air: quick beats, wings mostly up; settled: a slow open and close
  const fly = 0.35 + 0.85 * Math.sin(u * 23);
  const sit = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(u * 2.4));
  out.flap = fly + (sit - fly) * rest;
  out.rest = rest;
  return out;
}

// A fresh pose to write into.
export function newPose(): ButterflyPose {
  return { x: 0, y: 0, z: 0, yaw: 0, flap: 0, rest: 0 };
}
