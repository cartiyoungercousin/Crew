import { describe, expect, it } from 'vitest';
import { boxesOverlap, firstOverlap, itemBox, overlapDepth, type SolidBox } from './overlap';

const box = (x: number, z: number, hx: number, hz: number, yaw = 0, y0 = 0, y1 = 1): SolidBox => ({
  x,
  z,
  hx,
  hz,
  yaw,
  y0,
  y1,
});

describe('solid boxes', () => {
  it('overlap when their footprints and heights do; flush ones only touch', () => {
    expect(boxesOverlap(box(0, 0, 1, 1), box(1.5, 0, 1, 1))).toBe(true);
    expect(overlapDepth(box(0, 0, 1, 1), box(1.5, 0, 1, 1))).toBeCloseTo(0.5, 9);
    expect(boxesOverlap(box(0, 0, 1, 1), box(2, 0, 1, 1))).toBe(false);
    expect(boxesOverlap(box(0, 0, 1, 1), box(2.005, 0, 1, 1))).toBe(false);
    // one above the other: a shelf over a desk
    expect(boxesOverlap(box(0, 0, 1, 1, 0, 0, 0.75), box(0, 0, 1, 1, 0, 1.2, 2))).toBe(false);
    // footprints only (no heights) are infinitely tall
    expect(boxesOverlap({ x: 0, z: 0, hx: 1, hz: 1, yaw: 0 }, box(0, 0, 0.2, 0.2, 0, 5, 6))).toBe(
      true,
    );
  });

  it('turned boxes: the corner of a diamond misses a square its bounding box would hit', () => {
    const diamond = box(1.8, 0, 0.7, 0.7, Math.PI / 4); // its corner reaches x 1.8 - 0.99 = 0.81
    expect(boxesOverlap(box(0, 0, 1, 1), diamond)).toBe(true);
    const far = box(1.8, 1.8, 0.7, 0.7, Math.PI / 4);
    expect(boxesOverlap(box(0, 0, 1, 1), far)).toBe(false);
  });

  it('names the first fixture in the way, and turns a catalog item exactly', () => {
    const fixtures = [
      { id: 'planter', ...box(5, 0, 1, 0.25) },
      { id: 'waterTower', ...box(0, 0, 0.9, 0.9, 0, 0, 4) },
    ];
    const sofa = itemBox(
      { x: 0.5, z: 1.5, rot: 90 },
      { footprint: { w: 2, d: 0.9 }, height: 0.8 },
    )!;
    expect(sofa.hx).toBe(1);
    expect(sofa.yaw).toBeCloseTo(Math.PI / 2, 9);
    expect(firstOverlap(sofa, fixtures)).toBe('waterTower');
    const clear = itemBox({ x: 0.5, z: 3, rot: 90 }, { footprint: { w: 2, d: 0.9 }, height: 0.8 })!;
    expect(firstOverlap(clear, fixtures)).toBeNull();
    const offset = itemBox(
      { x: 0, z: 0, rot: 90 },
      { footprint: { w: 1, d: 1, dx: 0, dz: 1 }, height: 1 },
      3.2,
    )!;
    expect(offset.x).toBeCloseTo(1, 9);
    expect(offset.y0).toBe(3.2);
    expect(itemBox({ x: 0, z: 0, rot: 0 }, { height: 1 })).toBeNull();
  });
});
