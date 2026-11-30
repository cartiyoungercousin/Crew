export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const rangeOf = (rng: Rng, lo: number, hi: number): number => lo + rng() * (hi - lo);

export function pickOne<T>(rng: Rng, list: readonly T[]): T {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))]!;
}

// A weighted draw; entries with weight <= 0 are never picked. Returns null when nothing can be
// picked.
export function pickWeighted<T>(
  rng: Rng,
  list: readonly T[],
  weightOf: (item: T) => number,
): T | null {
  let total = 0;
  for (const item of list) total += Math.max(0, weightOf(item));
  if (total <= 0) return null;
  let r = rng() * total;
  for (const item of list) {
    const w = Math.max(0, weightOf(item));
    if (w <= 0) continue;
    r -= w;
    if (r <= 0) return item;
  }
  return list[list.length - 1] ?? null;
}

// Plus or minus `fraction` around 1 (0.1 -> 0.9..1.1).
export const jitter = (rng: Rng, fraction: number): number => 1 + (rng() * 2 - 1) * fraction;
