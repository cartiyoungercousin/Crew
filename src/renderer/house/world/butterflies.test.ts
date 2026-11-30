import { describe, expect, it } from 'vitest';
import {
  BUTTERFLY_COLORS,
  FLOWER_TOP,
  MAX_BUTTERFLIES,
  butterflyPose,
  newPose,
  planButterflies,
} from './butterflies';
import type { LawnSprig } from './lifePlan';
import { wingGeometry } from './LotLife';

function lawn(n: number, seed = 7): LawnSprig[] {
  let s = seed;
  const r = (): number => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  return Array.from({ length: n }, () => ({
    x: r() * 40,
    z: r() * 48,
    s: 0.75 + r() * 0.5,
    yaw: r() * 6,
    c: 0,
  }));
}

describe('butterflies', () => {
  it('plans the same butterflies for the same lawn, spread out, a few at most', () => {
    const flowers = lawn(120);
    const a = planButterflies(flowers);
    const b = planButterflies(flowers.map((f) => ({ ...f })));
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
    expect(a.length).toBeLessThanOrEqual(MAX_BUTTERFLIES);
    for (const x of a) {
      expect(flowers.some((f) => f.x === x.ax && f.z === x.az)).toBe(true);
      expect(x.c).toBeGreaterThanOrEqual(0);
      expect(x.c).toBeLessThan(BUTTERFLY_COLORS.length);
      for (const y of a)
        if (x !== y) expect(Math.hypot(x.ax - y.ax, x.az - y.az)).toBeGreaterThan(3);
    }
    // another lawn, other butterflies
    expect(planButterflies(lawn(120, 99))).not.toEqual(a);
    expect(planButterflies([])).toEqual([]);
  });

  it('keeps to its flower, over the lawn, and moves smoothly (no jump at the wrap of its cycle)', () => {
    const [b] = planButterflies(lawn(60));
    if (!b) throw new Error('no butterfly');
    const p = newPose();
    let prev: { x: number; y: number; z: number } | null = null;
    let rested = 0;
    for (let t = 0; t < 120; t += 1 / 30) {
      butterflyPose(b, t, p);
      expect(Math.hypot(p.x - b.ax, p.z - b.az)).toBeLessThan(Math.hypot(b.rx, b.rz) + 0.2);
      expect(p.y).toBeGreaterThan(0.15);
      expect(p.y).toBeLessThan(1.0);
      expect(Number.isFinite(p.yaw)).toBe(true);
      if (prev) expect(Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z)).toBeLessThan(0.12);
      prev = { x: p.x, y: p.y, z: p.z };
      if (p.rest > 0.99) {
        rested++;
        // settled on the flower head
        expect(Math.hypot(p.x - b.ax, p.z - b.az)).toBeLessThan(0.02);
        expect(Math.abs(p.y - (FLOWER_TOP * b.s + 0.012))).toBeLessThan(0.02);
      }
    }
    expect(rested).toBeGreaterThan(30);
  });

  it('a pose depends only on the time', () => {
    const [b] = planButterflies(lawn(40));
    if (!b) throw new Error('no butterfly');
    const one = { ...butterflyPose(b, 12.3, newPose()) };
    butterflyPose(b, 50, newPose());
    expect(butterflyPose(b, 12.3, newPose())).toEqual(one);
  });

  it('the wing is a small coloured fan hinged on the body line, freed with its mesh', () => {
    const g = wingGeometry();
    const pos = g.getAttribute('position');
    expect(g.getAttribute('color').count).toBe(pos.count);
    for (let i = 0; i < pos.count; i++) {
      expect(pos.getX(i)).toBeGreaterThanOrEqual(0);
      expect(pos.getX(i)).toBeLessThan(0.05);
      expect(pos.getY(i)).toBe(0);
    }
    let disposed = false;
    g.addEventListener('dispose', () => {
      disposed = true;
    });
    g.dispose();
    expect(disposed).toBe(true);
  });
});
