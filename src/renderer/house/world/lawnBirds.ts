// A few sparrows on the user's lawn (Crew House quality pass)

import type { LawnSprig } from './lifePlan';

// Soft garden browns, a bird a little different from the next (multiplied into the bird's own
// colours).
export const BIRD_TINTS = ['#FFFFFF', '#F2E6D8', '#E6E0D8', '#FFF4E4'] as const;

export const MAX_BIRDS = 3;
// The user closer than this (m) flushes the group; it lands again once the user is farther than
// RETURN_RANGE.
export const FLUSH_RANGE = 3.6;
export const RETURN_RANGE = 7;
export const FLIGHT = 2.4;
export const AWAY_MIN = 14;

// One beat of a bird's day on the ground (s): each beat it hops, pecks or looks round.
const BEAT = 0.85;
const HOP_EVERY = 5;

export interface LawnBird {
  hx: number;
  hz: number;
  r: number;
  // Its own offsets in time and round its patch, and a tint index into BIRD_TINTS.
  phase: number;
  turn: number;
  c: number;
}

export interface BirdPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  flap: number;
  /** 0 on the ground, 1 in the air */
  flying: number;
}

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

function hash(n: number, salt: number): number {
  let h = Math.imul(n | 0, 0x27d4eb2d) ^ Math.imul(salt | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export function planBirds(tufts: readonly LawnSprig[], max: number = MAX_BIRDS): LawnBird[] {
  if (!tufts.length || max <= 0) return [];
  let seed = 0x9e3779b9;
  for (let i = 0; i < tufts.length; i += 7) {
    const t = tufts[i] as LawnSprig;
    seed = Math.imul(seed ^ Math.round(t.x * 53 + t.z * 19), 16777619);
  }
  const rnd = rng(seed);
  const home = tufts[Math.floor(rnd() * tufts.length)] as LawnSprig;
  const n = 2 + Math.floor(rnd() * (max - 1));
  const out: LawnBird[] = [];
  for (let i = 0; i < Math.min(n, max); i++) {
    const a = rnd() * Math.PI * 2;
    const d = i === 0 ? 0 : 0.5 + rnd() * 0.6;
    out.push({
      hx: home.x + Math.cos(a) * d,
      hz: home.z + Math.sin(a) * d,
      r: 0.35 + rnd() * 0.3,
      phase: rnd() * 1000,
      turn: rnd() * Math.PI * 2,
      c: Math.floor(rnd() * BIRD_TINTS.length),
    });
  }
  return out;
}

const hopsAt = (b: LawnBird, k: number): boolean =>
  ((k % HOP_EVERY) + HOP_EVERY) % HOP_EVERY === 0 || hash(k, Math.round(b.phase)) < 0.4;

function spot(b: LawnBird, k: number, out: { x: number; z: number }): void {
  const a = b.turn + k * 0.21 + 0.8 * Math.sin(k * 0.29 + b.phase);
  const r = b.r * (0.55 + 0.45 * Math.sin(k * 0.53 + b.phase * 0.5));
  out.x = b.hx + Math.cos(a) * r;
  out.z = b.hz + Math.sin(a) * r;
}

const _p = { x: 0, z: 0 };
const _q = { x: 0, z: 0 };

export function groundPose(b: LawnBird, t: number, out: BirdPose): BirdPose {
  const u = t / BEAT + b.phase;
  const k = Math.floor(u);
  const f = u - k;
  // the spot it stood on before this beat: the last beat (before this one) it hopped at (at most
  // HOP_EVERY back)
  let prev = k - 1;
  while (!hopsAt(b, prev)) prev--;
  spot(b, prev, _p);
  const salt = Math.round(b.phase);
  out.flap = 0;
  out.flying = 0;
  out.pitch = 0;
  if (hopsAt(b, k)) {
    spot(b, k, _q);
    // a quick hop in the first part of the beat, then it stands
    const h = Math.min(1, f / 0.32);
    const e = h * h * (3 - 2 * h);
    out.x = _p.x + (_q.x - _p.x) * e;
    out.z = _p.z + (_q.z - _p.z) * e;
    const len = Math.hypot(_q.x - _p.x, _q.z - _p.z);
    out.y = h < 1 ? Math.sin(h * Math.PI) * (0.035 + len * 0.12) : 0;
    out.yaw = Math.atan2(_q.x - _p.x, _q.z - _p.z);
  } else {
    out.x = _p.x;
    out.z = _p.z;
    out.y = 0;
    // it keeps facing the way it last hopped, give or take a look round
    let before = prev - 1;
    while (!hopsAt(b, before)) before--;
    spot(b, before, _q);
    const look = hash(k, salt + 7);
    out.yaw = Math.atan2(_p.x - _q.x, _p.z - _q.z) + (look < 0.5 ? (look - 0.25) * 2.4 : 0);
    // or it pecks: two quick dips
    if (look >= 0.5) out.pitch = 0.75 * Math.max(0, Math.sin(f * Math.PI * 4)) * (f < 0.5 ? 1 : 0);
  }
  return out;
}

export function flightPose(
  from: { x: number; z: number; yaw: number },
  ax: number,
  az: number,
  s: number,
  t: number,
  out: BirdPose,
): BirdPose {
  const k = Math.max(0, Math.min(1, s));
  out.x = from.x + ax * k * 9;
  out.z = from.z + az * k * 9;
  out.y = Math.pow(k, 0.7) * 5.5;
  out.yaw = Math.atan2(ax, az);
  out.pitch = -0.35 * Math.min(1, k * 4);
  out.flap = 0.25 + 0.95 * Math.sin(t * 34);
  out.flying = k > 0 ? 1 : 0;
  return out;
}

export function newBirdPose(): BirdPose {
  return { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, flap: 0, flying: 0 };
}

export interface Flock {
  state: 'ground' | 'off' | 'away' | 'back';
  at: number;
  // The direction they fled (unit, on the ground).
  ax: number;
  az: number;
}

export function newFlock(): Flock {
  return { state: 'ground', at: 0, ax: 0, az: 1 };
}

export function stepFlock(
  flock: Flock,
  birds: readonly LawnBird[],
  t: number,
  viewer: { x: number; z: number } | null,
): number {
  let near = Infinity;
  let cx = 0;
  let cz = 0;
  for (const b of birds) {
    cx += b.hx / birds.length;
    cz += b.hz / birds.length;
    if (viewer) near = Math.min(near, Math.hypot(viewer.x - b.hx, viewer.z - b.hz));
  }
  switch (flock.state) {
    case 'ground':
      if (viewer && near < FLUSH_RANGE) {
        const dx = cx - viewer.x;
        const dz = cz - viewer.z;
        const d = Math.hypot(dx, dz) || 1;
        flock.state = 'off';
        flock.at = t;
        flock.ax = dx / d;
        flock.az = dz / d;
      }
      return 0;
    case 'off':
      if (t - flock.at >= FLIGHT) {
        flock.state = 'away';
        flock.at = t;
        return 1;
      }
      return (t - flock.at) / FLIGHT;
    case 'away':
      if (t - flock.at >= AWAY_MIN && (!viewer || near > RETURN_RANGE)) {
        flock.state = 'back';
        flock.at = t;
      }
      return 1;
    case 'back':
      if (t - flock.at >= FLIGHT) {
        flock.state = 'ground';
        return 0;
      }
      return 1 - (t - flock.at) / FLIGHT;
  }
}
