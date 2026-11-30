import { describe, expect, it } from 'vitest';
import {
  MAX_VIEW_HEIGHT,
  MIN_VIEW_HEIGHT,
  azimuthOfStep,
  clampPoint,
  clampViewHeight,
  easeTo,
  eyeDirection,
  fitViewHeight,
  groundAxes,
  levelAtHeight,
  panByKeys,
  panByPixels,
  projectedExtent,
  zoomFactorFromWheel,
} from './overviewMath';

describe('orbit steps', () => {
  it('start on the (+x, +z) diagonal and turn a quarter each step', () => {
    const d0 = eyeDirection(azimuthOfStep(0));
    expect(d0.x).toBeCloseTo(d0.z, 9);
    expect(d0.x).toBeGreaterThan(0);
    const d1 = eyeDirection(azimuthOfStep(1));
    expect(d1.x).toBeLessThan(0);
    expect(d1.z).toBeGreaterThan(0);
    expect(eyeDirection(azimuthOfStep(4)).x).toBeCloseTo(d0.x, 9);
    expect(Math.hypot(d0.x, d0.y, d0.z)).toBeCloseTo(1, 9);
  });

  it('looks from above: the camera direction always points up', () => {
    for (let i = 0; i < 4; i++) expect(eyeDirection(azimuthOfStep(i)).y).toBeGreaterThan(0.5);
  });
});

describe('easing', () => {
  it('settles on the target, never overshoots, and is frame-rate independent', () => {
    let a = 0;
    for (let i = 0; i < 120; i++) {
      a = easeTo(a, 10, 1 / 60);
      expect(a).toBeLessThanOrEqual(10);
    }
    expect(a).toBe(10);
    let slow = 0;
    for (let i = 0; i < 30; i++) slow = easeTo(slow, 10, 1 / 15);
    expect(slow).toBe(10);
    expect(easeTo(0, 10, 0.016, 0)).toBe(10);
  });
});

describe('panning', () => {
  it('keeps the point under the pointer under it: dragging right moves the target left on screen', () => {
    const t = { x: 0, y: 1, z: 0 };
    const az = azimuthOfStep(0);
    const { right } = groundAxes(az);
    const moved = panByPixels(t, az, 100, 0, 0.05);
    expect((moved.x - t.x) * right.x + (moved.z - t.z) * right.z).toBeCloseTo(-5, 9);
    expect(moved.y).toBe(1);
  });

  it('pans along the screen axes by key', () => {
    const az = azimuthOfStep(1);
    const { right, up } = groundAxes(az);
    const p = panByKeys({ x: 5, y: 0, z: 5 }, az, 2, 3);
    expect(p.x).toBeCloseTo(5 + right.x * 2 + up.x * 3, 9);
    expect(p.z).toBeCloseTo(5 + right.z * 2 + up.z * 3, 9);
  });

  it('keeps the target inside the bounds', () => {
    expect(clampPoint({ x: 500, y: 2, z: -500 }, { x: 0, z: -10 }, { x: 100, z: 10 })).toEqual({
      x: 100,
      y: 2,
      z: -10,
    });
  });
});

describe('zoom and framing', () => {
  it('clamps the visible height and turns a wheel notch into a gentle factor', () => {
    expect(clampViewHeight(1)).toBe(MIN_VIEW_HEIGHT);
    expect(clampViewHeight(1e6)).toBe(MAX_VIEW_HEIGHT);
    expect(zoomFactorFromWheel(100)).toBeGreaterThan(1);
    expect(zoomFactorFromWheel(-100)).toBeLessThan(1);
    expect(zoomFactorFromWheel(1e9)).toBeLessThan(2);
  });

  it('fits a bigger house with a taller view, and a wide window with a shorter one', () => {
    const small = { minX: 0, maxX: 10, minY: 0, maxY: 3, minZ: 0, maxZ: 10 };
    const big = { minX: 0, maxX: 30, minY: 0, maxY: 3, minZ: 0, maxZ: 30 };
    const az = azimuthOfStep(0);
    expect(fitViewHeight(big, az, 1.6)).toBeGreaterThan(fitViewHeight(small, az, 1.6));
    expect(fitViewHeight(big, az, 3)).toBeLessThanOrEqual(fitViewHeight(big, az, 1));
    const ext = projectedExtent(big, az);
    expect(ext.w).toBeGreaterThan(30);
    expect(ext.h).toBeGreaterThan(0);
  });

  it('says which level a height belongs to', () => {
    expect([-3.2, 0, 1.5, 3.2, 9.7].map(levelAtHeight)).toEqual([-1, 0, 0, 1, 3]);
  });
});
