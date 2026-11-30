import { describe, expect, it } from 'vitest';
import { fastEnoughToClimb, housePixelRatio, stepToward } from './HouseScene';

describe('the house earns a quality level back', () => {
  it('with a 60 fps loop (16.7 ms frames): the old 13 ms rule could never be met', () => {
    expect(fastEnoughToClimb(Array.from({ length: 600 }, () => 16.7))).toBe(true);
  });

  it('not while frames are slow, or while more than a tenth of them are', () => {
    expect(fastEnoughToClimb(Array.from({ length: 600 }, () => 19))).toBe(false);
    const hitchy = Array.from({ length: 600 }, (_, i) => (i % 8 === 0 ? 40 : 16.7));
    expect(fastEnoughToClimb(hitchy)).toBe(false);
    const rare = Array.from({ length: 600 }, (_, i) => (i % 20 === 0 ? 40 : 16.7));
    expect(fastEnoughToClimb(rare)).toBe(true);
    expect(fastEnoughToClimb([])).toBe(false);
  });
});

describe('the house render pixel ratio', () => {
  it('is at most 1.5, and 1 at graphics off (a Retina screen draws a third of the pixels)', () => {
    expect(housePixelRatio(2, 'high')).toBe(1.5);
    expect(housePixelRatio(2, 'low')).toBe(1.5);
    expect(housePixelRatio(2, 'off')).toBe(1);
    expect(housePixelRatio(1, 'high')).toBe(1);
    expect(housePixelRatio(1.25, 'low')).toBe(1.25);
    expect(housePixelRatio(0, 'high')).toBe(1);
  });
});

describe('the house climbs back after an automatic step down', () => {
  it('one level at a time, never above the owner’s setting', () => {
    expect(stepToward('off', 'high')).toBe('low');
    expect(stepToward('low', 'high')).toBe('high');
    expect(stepToward('high', 'high')).toBeNull();
    expect(stepToward('off', 'low')).toBe('low');
    expect(stepToward('low', 'low')).toBeNull();
    expect(stepToward('off', 'off')).toBeNull();
  });
});
