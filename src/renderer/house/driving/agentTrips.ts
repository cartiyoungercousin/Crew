// When agents borrow one of the user's vehicles, which one and who goes (Crew House driving).

import type { TierId } from '@shared/home/blueprint';

/** Seconds from entering the house to the first trip, and from the end of one to the next */
const FIRST = [50, 150] as const;
const REST = [150, 330] as const;
const FROM_HOUR = 6;
const TO_HOUR = 23;
// The user stands this near a vehicle: it is theirs to take.
export const OWNERS_REACH = 5;
const COMPANY = 0.4;

const TWO_AT_ONCE: ReadonlySet<TierId> = new Set(['estate', 'castle', 'tower', 'skyscraper']);

/** The most vehicles out at the same time */
export function mostTrips(tier: TierId): number {
  return TWO_AT_ONCE.has(tier) ? 2 : 1;
}

export function nextTripIn(first: boolean, random: () => number): number {
  const [a, b] = first ? FIRST : REST;
  return a + (b - a) * random();
}

export interface TripWishes {
  hour: number;
  reducedMotion: boolean;
  out: number;
  most: number;
}

// May a trip start now?
export function mayStart(w: TripWishes): boolean {
  return !w.reducedMotion && w.hour >= FROM_HOUR && w.hour < TO_HOUR && w.out < w.most;
}

export function vehiclesToTry<T extends { uid: string; home: { x: number; z: number } }>(
  cars: readonly T[],
  owner: { x: number; z: number } | null,
  last: string | null,
  random: () => number,
): T[] {
  const free = cars.filter(
    (c) => !owner || Math.hypot(c.home.x - owner.x, c.home.z - owner.z) > OWNERS_REACH,
  );
  return free
    .map((c) => ({ c, k: random() + (c.uid === last ? 1 : 0) }))
    .sort((a, b) => a.k - b.k)
    .map(({ c }) => c);
}

export interface IdleAgent {
  id: string;
  hands: boolean;
  // Short arms: not everything has its bars within reach (ridePoints.ts).
  small: boolean;
  level: number;
  x: number;
  z: number;
}

export function pickRiders(
  idle: readonly IdleAgent[],
  at: { x: number; z: number },
  seats: number,
  random: () => number,
  /** Can somebody small drive it? */
  small = true,
): { driver: string; passenger: string | null } | null {
  const far = (a: IdleAgent): number =>
    (Math.hypot(a.x - at.x, a.z - at.z) + Math.abs(a.level) * 14) * (0.7 + random() * 0.6);
  const near = idle.map((a) => ({ a, d: far(a) })).sort((p, q) => p.d - q.d);
  const driver = near.find(({ a }) => a.hands && (small || !a.small))?.a;
  if (!driver) return null;
  const company = seats > 1 && random() < COMPANY;
  const other = company ? near.find(({ a, d }) => a.id !== driver.id && d < 40)?.a : undefined;
  return { driver: driver.id, passenger: other?.id ?? null };
}
