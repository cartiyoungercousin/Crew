import { STARTER_TIER, type TierId } from './blueprint';

export const TIER_CAPACITY: Readonly<Record<TierId, number>> = {
  cabin: 4,
  cottage: 6,
  house: 10,
  villa: 16,
  tower: 24,
  skyscraper: 40,
  estate: 56,
  castle: 72,
};

// What one bought expansion adds.
export const EXPANSION_CAPACITY = 2;

export function houseCapacity(tier: TierId, expansions: number): number {
  const base = TIER_CAPACITY[tier] ?? TIER_CAPACITY[STARTER_TIER];
  return base + EXPANSION_CAPACITY * Math.max(0, Math.floor(expansions));
}

// The capacity of a home view's layout (no view yet: the starting tier's).
export function capacityOfHome(
  view: { tier: TierId; layout: { expansions: readonly string[] } } | null,
): number {
  return view
    ? houseCapacity(view.tier, view.layout.expansions.length)
    : TIER_CAPACITY[STARTER_TIER];
}
