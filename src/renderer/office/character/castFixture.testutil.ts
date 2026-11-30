// The bundled roster as the "new faces" cast update leaves it, in the shape the draw works on
// (tests only)

import type { PoolCharacter } from './assign';

// Anime girls (pick-only), the anime man, six people and three animals.
export const SHIPPED_CAST: PoolCharacter[] = [
  { id: 'shino', source: 'bundled', inRandomPool: false, group: 'anime' },
  { id: 'shibu', source: 'bundled', inRandomPool: false, group: 'anime' },
  { id: 'vivi', source: 'bundled', inRandomPool: false, group: 'anime' },
  { id: 'victoria', source: 'bundled', inRandomPool: false, group: 'anime' },
  { id: 'vita', source: 'bundled', inRandomPool: false, group: 'anime' },
  { id: 'fumiriya', source: 'bundled', group: 'anime' },
  { id: 'theo', source: 'bundled', group: 'people' },
  { id: 'maya', source: 'bundled', group: 'people' },
  { id: 'jonah', source: 'bundled', group: 'people' },
  { id: 'priya', source: 'bundled', group: 'people' },
  { id: 'gus', source: 'bundled', group: 'people' },
  { id: 'mei', source: 'bundled', group: 'people' },
  { id: 'pug', source: 'bundled', group: 'animals' },
  { id: 'cat', source: 'bundled', group: 'animals' },
  { id: 'dog', source: 'bundled', group: 'animals' },
];

/** looks per character in the shipped cast */
export const SHIPPED_LOOKS = new Map(SHIPPED_CAST.map((c) => [c.id, 3] as const));

// A small deterministic random source (mulberry32).
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
