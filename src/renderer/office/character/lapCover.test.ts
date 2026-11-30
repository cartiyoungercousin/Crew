import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { lapCoverPlacement, needsLapCover } from './lapCover';

const chain = (part: 'front' | 'side' | 'back') => ({ part });

describe('needsLapCover', () => {
  it('is not needed for a skirt rig with front, side and back chains', () => {
    const six = [
      chain('front'),
      chain('front'),
      chain('side'),
      chain('side'),
      chain('back'),
      chain('back'),
    ];
    expect(needsLapCover(six)).toBe(false);
  });

  it('is needed when the skirt has too few chains or none in front', () => {
    expect(needsLapCover([chain('side'), chain('back')])).toBe(true);
    expect(needsLapCover([chain('side'), chain('side'), chain('back'), chain('back')])).toBe(true);
    expect(needsLapCover([chain('front'), chain('back')])).toBe(true);
  });

  it('is never needed without a skirt', () => {
    expect(needsLapCover([])).toBe(false);
  });
});

describe('lapCoverPlacement', () => {
  it('lies along the thigh, over its middle, a little above the axis, as long as the thigh', () => {
    const hip = new Vector3(0, 0.5, 0);
    const knee = new Vector3(0.1, 0.46, 0.4);
    const p = lapCoverPlacement(hip, knee, 0.07);
    const along = knee.clone().sub(hip);
    const mid = hip.clone().addScaledVector(along, 0.5);
    expect(p.position.x).toBeCloseTo(mid.x, 8);
    expect(p.position.z).toBeCloseTo(mid.z, 8);
    expect(p.position.y).toBeGreaterThan(mid.y);
    // its long axis (+Z) is turned onto the thigh direction
    const axis = new Vector3(0, 0, 1).applyQuaternion(p.quaternion);
    expect(axis.distanceTo(along.clone().normalize())).toBeLessThan(1e-8);
    expect(p.length * 2).toBeGreaterThanOrEqual(along.length());
    expect(p.length * 2).toBeLessThan(along.length() * 1.1);
    expect(p.radius).toBeGreaterThan(0.07);
  });
});
