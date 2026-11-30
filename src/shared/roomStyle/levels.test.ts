import { describe, expect, it } from 'vitest';
import { LEVEL_PRICE_FACTOR } from './pricing';
import {
  LEVEL_DESIGN_TOTALS,
  LEVEL_TOTALS,
  MAX_ROOM_LEVEL,
  growthMetres,
  hasGoldPlate,
  hasLoft,
  isRoomLevel,
  levelTotal,
  moodAllowed,
  nextLevel,
  roomGrowth,
  stepCost,
  viewAllowed,
} from './levels';

describe('room levels', () => {
  it('uses the owner-approved cumulative costs (docs/COSMETICS_PLAN.md section 1), 2.5 times the first scale', () => {
    const plan: Record<number, number> = {
      1: 0,
      2: 2_500,
      3: 7_500,
      4: 15_000,
      5: 25_000,
      6: 40_000,
      7: 62_500,
      8: 100_000,
      9: 162_500,
      10: 250_000,
    };
    for (const [level, total] of Object.entries(plan))
      expect(levelTotal(Number(level))).toBe(total);
    expect(MAX_ROOM_LEVEL).toBe(10);
  });

  it('keeps the shape of the first curve: every total is the design total times one factor', () => {
    for (let level = 1; level <= MAX_ROOM_LEVEL; level++)
      expect(LEVEL_TOTALS[level]).toBe(LEVEL_DESIGN_TOTALS[level]! * LEVEL_PRICE_FACTOR);
  });

  it('prices each step as the difference, so the steps add up to the cumulative cost', () => {
    let sum = 0;
    for (let level = 2; level <= MAX_ROOM_LEVEL; level++) {
      const cost = stepCost(level);
      expect(cost).toBeGreaterThan(0);
      sum += cost;
      expect(sum).toBe(LEVEL_TOTALS[level]);
    }
    expect(stepCost(2)).toBe(2_500);
    expect(stepCost(3)).toBe(5_000);
    expect(stepCost(10)).toBe(87_500);
    expect(sum).toBe(250_000);
  });

  it('has no cost at level 1, below it or past the top', () => {
    expect(stepCost(1)).toBe(0);
    expect(stepCost(0)).toBe(0);
    expect(stepCost(11)).toBe(0);
    expect(stepCost(2.5)).toBe(0);
    expect(levelTotal(99)).toBe(250_000);
    expect(levelTotal(-3)).toBe(0);
  });

  it('goes up one level at a time and stops at ten', () => {
    expect(nextLevel(1)).toBe(2);
    expect(nextLevel(9)).toBe(10);
    expect(nextLevel(10)).toBeNull();
    expect(nextLevel(0)).toBeNull();
    expect(isRoomLevel(10)).toBe(true);
    expect(isRoomLevel(11)).toBe(false);
    expect(isRoomLevel('3')).toBe(false);
  });

  it('widens the floor by one metre per two levels, east and south', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(growthMetres)).toEqual([
      0, 1, 1, 2, 2, 3, 3, 4, 4, 5,
    ]);
    expect(roomGrowth(6)).toEqual({ x: 3, z: 3 });
    expect(roomGrowth(1)).toEqual({ x: 0, z: 0 });
    expect(growthMetres(0)).toBe(0);
  });

  it('opens views at level 4, moods at 7, the loft at 9 and the gold plate at 10', () => {
    expect(viewAllowed(3, 'city')).toBe(false);
    expect(viewAllowed(3, 'none')).toBe(true);
    expect(viewAllowed(4, 'sea')).toBe(true);
    expect(moodAllowed(6, 'neon')).toBe(false);
    expect(moodAllowed(6, 'default')).toBe(true);
    expect(moodAllowed(7, 'fairy')).toBe(true);
    expect(hasLoft(8)).toBe(false);
    expect(hasLoft(9)).toBe(true);
    expect(hasGoldPlate(9)).toBe(false);
    expect(hasGoldPlate(10)).toBe(true);
  });
});
