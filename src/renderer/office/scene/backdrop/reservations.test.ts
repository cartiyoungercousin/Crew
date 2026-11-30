import { describe, expect, it } from 'vitest';
import { createRng } from './rng';
import { Ledger, NO_ZONES, zonesOverlap, type Zones } from './reservations';
import {
  clipToRect,
  containsPoint,
  hull,
  overlapDepth,
  polyArea,
  polysOverlap,
  type Poly,
} from './zoneGeometry';

const rect = (x0: number, y0: number, x1: number, y1: number): Poly => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const zones = (...ground: Poly[]): Zones => ({ ground, air: [] });

describe('zone geometry', () => {
  it('hulls a point cloud and measures it', () => {
    const h = hull([
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 3 },
      { x: 0, y: 3 },
      { x: 2, y: 1 },
      { x: 1, y: 2 },
    ]);
    expect(h).toHaveLength(4);
    expect(polyArea(h)).toBeCloseTo(12);
    expect(containsPoint(h, { x: 2, y: 1 })).toBe(true);
    expect(containsPoint(h, { x: 5, y: 1 })).toBe(false);
    expect(containsPoint(h, { x: 4.5, y: 1 }, 1)).toBe(true);
  });

  it('clips to the window, and to nothing when outside it', () => {
    const win = { x0: 0, y0: 0, x1: 10, y1: 10 };
    expect(polyArea(clipToRect(rect(-5, -5, 5, 5), win))).toBeCloseTo(25);
    expect(polyArea(clipToRect(rect(2, 2, 4, 4), win))).toBeCloseTo(4);
    expect(clipToRect(rect(20, 20, 30, 30), win)).toHaveLength(0);
    expect(polyArea(clipToRect(rect(-100, -100, 100, 100), win))).toBeCloseTo(100);
  });

  it('measures how far two convex shapes overlap (separating axes)', () => {
    expect(overlapDepth(rect(0, 0, 10, 10), rect(5, 5, 15, 15))).toBeCloseTo(5);
    expect(overlapDepth(rect(0, 0, 10, 10), rect(10, 0, 20, 10))).toBeLessThanOrEqual(0);
    expect(overlapDepth(rect(0, 0, 10, 10), rect(11, 0, 20, 10))).toBeLessThan(0);
    // a tilted strip against a box
    const tilted: Poly = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 12, y: 8 },
      { x: 2, y: -2 },
    ];
    expect(overlapDepth(tilted, rect(20, 20, 30, 30))).toBeLessThanOrEqual(0);
    expect(overlapDepth(tilted, rect(4, 4, 8, 8))).toBeGreaterThan(0);
  });

  it('lets shapes that only touch, or share a hair, pass', () => {
    expect(polysOverlap([rect(0, 0, 10, 10)], [rect(10, 0, 20, 10)])).toBe(false);
    expect(polysOverlap([rect(0, 0, 10, 10)], [rect(8, 0, 20, 10)])).toBe(false);
    expect(polysOverlap([rect(0, 0, 10, 10)], [rect(5, 0, 20, 10)])).toBe(true);
  });
});

describe('the reservation ledger', () => {
  it('grants free zones and refuses the same space at the same time', () => {
    const l = new Ledger();
    const a = rect(0, 0, 100, 100);
    expect(l.reserve('one', zones(a), 0, 10)).not.toBeNull();
    expect(l.reserve('two', zones(rect(50, 50, 150, 150)), 5, 15)).toBeNull();
    // the same space later, other space now
    expect(l.reserve('three', zones(a), 10, 20)).not.toBeNull();
    expect(l.reserve('four', zones(rect(200, 0, 300, 100)), 0, 10)).not.toBeNull();
    expect(l.violations()).toEqual([]);
  });

  it('frees zones when they are released, shortened or have expired', () => {
    const l = new Ledger();
    const a = rect(0, 0, 100, 100);
    const r = l.reserve('one', zones(a), 0, 50)!;
    expect(l.free(zones(a), 10, 20)).toBe(false);
    l.endAt(r.id, 12);
    expect(l.free(zones(a), 10, 20)).toBe(false);
    expect(l.free(zones(a), 12, 20)).toBe(true);
    l.prune(12);
    expect(l.held()).toHaveLength(0);
    const r2 = l.reserve('two', zones(a), 12, 30)!;
    expect(l.release(r2.id)).toBe(true);
    expect(l.release(r2.id)).toBe(false);
    expect(l.free(zones(a), 12, 30)).toBe(true);
  });

  it('names who is in the way', () => {
    const l = new Ledger();
    l.reserve('road scene', zones(rect(0, 0, 100, 100)), 0, 30);
    const c = l.conflicts(zones(rect(90, 0, 200, 100)), 10, 20);
    expect(c.map((r) => r.owner)).toEqual(['road scene']);
    expect(l.conflicts(NO_ZONES, 0, 100)).toEqual([]);
  });

  it('keeps the ground and the air apart: birds only mind what flies', () => {
    const l = new Ledger();
    const sky = rect(0, 0, 1000, 100);
    const car = rect(100, 40, 400, 140);
    l.reserve('car', zones(car), 0, 30);
    // birds hold the air layer only: a car underneath does not stop them...
    expect(l.free({ ground: [], air: [sky] }, 0, 20)).toBe(true);
    // ...but a balloon (ground and air) does
    l.reserve(
      'balloon',
      { ground: [rect(500, 0, 700, 100)], air: [rect(500, 0, 700, 100)] },
      0,
      30,
    );
    expect(l.free({ ground: [], air: [sky] }, 0, 20)).toBe(false);
    // and a balloon wanting the sky while birds cross it has to wait
    const l2 = new Ledger();
    l2.reserve('birds', { ground: [], air: [sky] }, 0, 20);
    expect(
      l2.free({ ground: [rect(500, 0, 700, 100)], air: [rect(500, 0, 700, 100)] }, 5, 40),
    ).toBe(false);
    expect(
      l2.free({ ground: [rect(500, 0, 700, 100)], air: [rect(500, 0, 700, 100)] }, 20, 40),
    ).toBe(true);
    expect(zonesOverlap(zones(car), { ground: [], air: [sky] })).toBe(false);
  });

  it('never holds two overlapping reservations, over thousands of random requests', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const rng = createRng(seed);
      const l = new Ledger();
      let granted = 0;
      let refused = 0;
      for (let i = 0; i < 400; i++) {
        const x = rng() * 900;
        const y = rng() * 500;
        const w = 20 + rng() * 300;
        const h = 20 + rng() * 200;
        const air = rng() < 0.3;
        const p = rect(x, y, x + w, y + h);
        const t0 = rng() * 600;
        const z: Zones = air ? { ground: [p], air: [p] } : { ground: [p], air: [] };
        const r = l.reserve(`s${seed}-${i}`, z, t0, t0 + 5 + rng() * 120);
        if (r) granted++;
        else refused++;
        if (rng() < 0.2 && l.held().length > 0) {
          const victim = l.held()[Math.floor(rng() * l.held().length)]!;
          l.release(victim.id);
        }
        if (rng() < 0.1) l.prune(rng() * 300);
        expect(l.violations()).toEqual([]);
      }
      expect(granted).toBeGreaterThan(5);
      expect(refused).toBeGreaterThan(5);
    }
  });
});
