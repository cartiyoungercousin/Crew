import { describe, expect, it } from 'vitest';
import { TIER_IDS } from './blueprint';
import { EXPANSION_CAPACITY, TIER_CAPACITY, capacityOfHome, houseCapacity } from './capacity';

describe('house capacity', () => {
  it('is 4, 6, 10, 16, 24, 40, 56 and 72 for the eight tiers', () => {
    expect(TIER_CAPACITY).toEqual({
      cabin: 4,
      cottage: 6,
      house: 10,
      villa: 16,
      tower: 24,
      skyscraper: 40,
      estate: 56,
      castle: 72,
    });
  });

  it('lists every tier and grows with the tier', () => {
    const list = TIER_IDS.map((t) => TIER_CAPACITY[t]);
    expect(list.every((n) => Number.isInteger(n) && n > 0)).toBe(true);
    expect([...list].sort((a, b) => a - b)).toEqual(list);
  });

  it('adds two per bought expansion and ignores nonsense', () => {
    expect(EXPANSION_CAPACITY).toBe(2);
    expect(houseCapacity('cottage', 0)).toBe(6);
    expect(houseCapacity('cottage', 1)).toBe(8);
    expect(houseCapacity('villa', 3)).toBe(22);
    expect(houseCapacity('skyscraper', 5)).toBe(50);
    expect(houseCapacity('cottage', -4)).toBe(6);
    expect(houseCapacity('cottage', 1.9)).toBe(8);
  });

  it('reads a home view: expansions bought count, no view is the starting Cabin', () => {
    expect(capacityOfHome(null)).toBe(4);
    expect(capacityOfHome({ tier: 'estate', layout: { expansions: [] } })).toBe(56);
    expect(capacityOfHome({ tier: 'castle', layout: { expansions: [] } })).toBe(72);
    expect(capacityOfHome({ tier: 'house', layout: { expansions: ['sunroom'] } })).toBe(12);
  });
});
