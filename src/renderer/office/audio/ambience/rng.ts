// small helpers over a random source (`() => number` in 0..1).

export { mulberry32 } from '../warm/synth';

export type Rng = () => number;

export const range = (rng: Rng, lo: number, hi: number): number => lo + (hi - lo) * rng();

export const logRange = (rng: Rng, lo: number, hi: number): number => lo * Math.pow(hi / lo, rng());

export const pick = <T>(rng: Rng, items: readonly T[]): T =>
  items[Math.min(items.length - 1, Math.floor(rng() * items.length))]!;

export function pickWeighted(rng: Rng, weights: readonly number[]): number {
  let total = 0;
  for (const w of weights) total += Math.max(0, w);
  if (total <= 0) return 0;
  let at = rng() * total;
  for (let i = 0; i < weights.length; i++) {
    at -= Math.max(0, weights[i]!);
    if (at < 0) return i;
  }
  return weights.length - 1;
}

export const chance = (rng: Rng, p: number): boolean => rng() < p;

export function gauss(rng: Rng): number {
  let s = 0;
  for (let i = 0; i < 6; i++) s += rng();
  return (s - 3) * Math.SQRT2;
}

export const logNormal = (rng: Rng, sigma: number): number => Math.exp(sigma * gauss(rng));

export function poissonGap(rng: Rng, perSecond: number, floor = 0): number {
  if (perSecond <= 1e-6) return Number.POSITIVE_INFINITY;
  return Math.max(floor, -Math.log(1 - rng() * 0.999999) / perSecond);
}

export const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;

/** 0 below `a`, 1 above `b`, a smooth S between */
export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
