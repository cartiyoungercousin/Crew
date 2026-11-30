import { describe, expect, it } from 'vitest';
import { BUMP_SECONDS, BUMP_SQUASH, bumpDirection, bumpPose } from './bump';

describe('bumpPose', () => {
  it('starts and ends at rest', () => {
    expect(bumpPose(0, false)).toEqual({ amount: 0, scaleY: 1, scaleXZ: 1 });
    expect(bumpPose(BUMP_SECONDS, false).amount).toBe(0);
    expect(bumpPose(BUMP_SECONDS + 1, false).scaleY).toBe(1);
    expect(bumpPose(-1, false).amount).toBe(0);
    expect(bumpPose(Number.NaN, false).amount).toBe(0);
  });

  it('lunges quickly, holds, then returns', () => {
    const fast = bumpPose(0.25, false);
    expect(fast.amount).toBeCloseTo(1, 5);
    expect(bumpPose(0.12, false).amount).toBeGreaterThan(0.6);
    expect(bumpPose(0.31, false).amount).toBe(1); // the held beat
    const back = bumpPose(0.7, false).amount;
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThan(1);
    expect(bumpPose(0.89, false).amount).toBeLessThan(0.05);
  });

  it('never goes beyond 0..1 and squashes by a small, bounded amount', () => {
    for (let t = 0; t < BUMP_SECONDS; t += 0.01) {
      const p = bumpPose(t, false);
      expect(p.amount).toBeGreaterThanOrEqual(0);
      expect(p.amount).toBeLessThanOrEqual(1);
      expect(p.scaleY).toBeGreaterThanOrEqual(1 - BUMP_SQUASH - 1e-9);
      expect(p.scaleY).toBeLessThanOrEqual(1);
      expect(p.scaleXZ).toBeGreaterThanOrEqual(1);
    }
  });

  it('does not move at all with reduced motion', () => {
    for (const t of [0, 0.1, 0.3, 0.6]) {
      expect(bumpPose(t, true)).toEqual({ amount: 0, scaleY: 1, scaleXZ: 1 });
    }
  });
});

describe('bumpDirection', () => {
  it('points from one floor spot to the other, as a unit vector', () => {
    const d = bumpDirection({ x: 0, z: 0 }, { x: 3, z: 4 });
    expect(d?.x).toBeCloseTo(0.6);
    expect(d?.z).toBeCloseTo(0.8);
  });
  it('is null with no target or the same spot', () => {
    expect(bumpDirection({ x: 1, z: 1 }, null)).toBeNull();
    expect(bumpDirection({ x: 1, z: 1 }, { x: 1.01, z: 1 })).toBeNull();
  });
});
