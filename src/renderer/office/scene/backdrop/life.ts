import type { Season } from './motion';
import { clamp, createRng, hash01, range } from './rng';
import type { Offset2 } from './motion';

export type CritterKind = 'butterfly' | 'bat' | 'dragonfly';

export interface Critter {
  kind: CritterKind;
  y: number;
  x: number;
  speed: number;
  a1: number;
  w1: number;
  p1: number;
  a2: number;
  w2: number;
  p2: number;
  flap: number;
  // Size in design px (the tile's width is this), and which colour.
  size: number;
  colour: number;
}

export interface LifeCounts {
  butterflies: number;
  bats: number;
  dragonflies: number;
}

export function layoutLife(counts: LifeCounts, seed = 67): Critter[] {
  const rng = createRng(seed);
  const out: Critter[] = [];
  const make = (kind: CritterKind, i: number, n: number): Critter => {
    const dir = hash01(seed, i, kind.length) < 0.5 ? -1 : 1;
    const bat = kind === 'bat';
    const dragon = kind === 'dragonfly';
    return {
      kind,
      y: range(rng, 0.12, 0.62),
      x: (i + rng() * 0.8) / Math.max(1, n),
      speed: dir * (bat ? range(rng, 22, 34) : dragon ? range(rng, 5, 11) : range(rng, 9, 17)),
      a1: bat ? range(rng, 40, 70) : dragon ? range(rng, 12, 26) : range(rng, 22, 44),
      w1: bat ? range(rng, 1.3, 2.1) : dragon ? range(rng, 0.9, 1.4) : range(rng, 0.5, 0.9),
      p1: rng() * Math.PI * 2,
      a2: bat ? range(rng, 12, 24) : range(rng, 6, 14),
      w2: bat ? range(rng, 3, 4.6) : range(rng, 1.6, 2.6),
      p2: rng() * Math.PI * 2,
      flap: bat ? range(rng, 8, 11) : dragon ? range(rng, 13, 16) : range(rng, 6, 8.5),
      size: bat ? range(rng, 26, 32) : dragon ? range(rng, 26, 32) : range(rng, 20, 26),
      colour: i % 4,
    };
  };
  for (let i = 0; i < counts.butterflies; i++) out.push(make('butterfly', i, counts.butterflies));
  for (let i = 0; i < counts.dragonflies; i++) out.push(make('dragonfly', i, counts.dragonflies));
  for (let i = 0; i < counts.bats; i++) out.push(make('bat', i, counts.bats));
  return out;
}

// How many of each kind are about at this moment
export function lifeAmounts(
  night: number,
  season: Season,
  wetness: number,
): Record<CritterKind, number> {
  const day = clamp(1 - night * 1.25, 0, 1);
  const dry = clamp(1 - wetness * 1.4, 0, 1);
  const butterflies = { spring: 1, summer: 1, autumn: 0.5, winter: 0 }[season];
  const dragonflies = { spring: 0.4, summer: 1, autumn: 0.3, winter: 0 }[season];
  const bats = { spring: 0.7, summer: 1, autumn: 0.7, winter: 0 }[season];
  return {
    butterfly: day * dry * butterflies,
    dragonfly: day * dry * dragonflies,
    bat: clamp(night * 1.25 - 0.25, 0, 1) * dry * bats,
  };
}

export interface CritterPose extends Offset2 {
  rot: number;
  frame: number;
}

export function critterPose(c: Critter, t: number, W: number, H: number, k: number, out: CritterPose): CritterPose {
  const pad = c.size * k * 2 + 40;
  const span = W + pad * 2;
  const along = c.x * span + c.speed * k * t;
  out.x = ((along % span) + span) % span - pad + Math.sin(t * c.w2 * 0.7 + c.p2) * c.a2 * 0.5 * k;
  const dy = c.a1 * k * Math.sin(t * c.w1 + c.p1) + c.a2 * k * Math.sin(t * c.w2 + c.p2);
  out.y = c.y * H + dy;
  const vy = c.a1 * k * c.w1 * Math.cos(t * c.w1 + c.p1);
  out.rot = clamp(Math.atan2(vy, Math.abs(c.speed * k) + 18) * 0.35, -0.5, 0.5) * Math.sign(c.speed || 1);
  out.frame = Math.floor(t * c.flap * 2 + c.p1) & 1;
  return out;
}

// The colour of a critter (0xRRGGBB): butterflies in four colours, bats nearly black, dragonflies
// teal
export function critterColour(c: Critter): number {
  if (c.kind === 'bat') return 0x1a1d3a;
  if (c.kind === 'dragonfly') return 0x4fb3c4;
  return [0xf6b26b, 0x74b9e8, 0xf6d37a, 0xf29bb2][c.colour % 4]!;
}
