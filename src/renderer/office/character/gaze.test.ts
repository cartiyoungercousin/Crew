import { describe, expect, it } from 'vitest';
import { gazeAngles } from './gaze';

describe('gazeAngles', () => {
  it('is zero when the target is straight ahead at head height', () => {
    const g = gazeAngles(0, 1, 0, 0, 1, 5, 0);
    expect(g.yaw).toBeCloseTo(0);
    expect(g.pitch).toBeCloseTo(0);
  });

  it('turns to the left (positive) for a target on the left, relative to the facing', () => {
    // Facing +Z, left is +X.
    expect(gazeAngles(0, 1, 0, 2, 1, 2, 0).yaw).toBeGreaterThan(0.5);
    expect(gazeAngles(0, 1, 0, -2, 1, 2, 0).yaw).toBeLessThan(-0.5);
    // Facing +X (yaw PI/2), a target on +Z is on the right
    expect(gazeAngles(0, 1, 0, 0, 1, 2, Math.PI / 2).yaw).toBeLessThan(-0.5);
  });

  it('looks down (positive pitch) at something below the head', () => {
    expect(gazeAngles(0, 1, 0, 0, 0.5, 1, 0).pitch).toBeGreaterThan(0.3);
    expect(gazeAngles(0, 1, 0, 0, 2, 1, 0).pitch).toBeLessThan(-0.3);
  });

  it('clamps to what a neck can do, and handles a target right on the head', () => {
    const behind = gazeAngles(0, 1, 0, 0, 1, -5, 0);
    expect(Math.abs(behind.yaw)).toBeLessThanOrEqual(1.0001);
    expect(Math.abs(gazeAngles(0, 1, 0, 0, -50, 0.01, 0).pitch)).toBeLessThanOrEqual(0.5501);
    const same = gazeAngles(0, 1, 0, 0, 1, 0, 0);
    expect(Number.isFinite(same.yaw + same.pitch)).toBe(true);
  });
});
