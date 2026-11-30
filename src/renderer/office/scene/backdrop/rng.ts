// A tiny seeded random generator (mulberry32) and stateless hashes.

export type Rng = () => number;

// mulberry32: 32 bits of state, uniform in [0, 1).
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A uniform number in [0, 1) from integers, with no state: the same inputs always give the same
// output
export function hash01(a: number, b = 0, c = 0, d = 0): number {
  let h =
    (a | 0) ^
    Math.imul(b | 0, 0x9e3779b1) ^
    Math.imul(c | 0, 0x85ebca6b) ^
    Math.imul(d | 0, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const range = (rng: Rng, lo: number, hi: number): number => lo + (hi - lo) * rng();

// A seed number from a string (for a vignette id).
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
