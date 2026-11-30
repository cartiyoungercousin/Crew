import { describe, expect, it } from 'vitest';
import {
  AWAY_MIN,
  BIRD_TINTS,
  FLIGHT,
  FLUSH_RANGE,
  MAX_BIRDS,
  RETURN_RANGE,
  flightPose,
  groundPose,
  newBirdPose,
  newFlock,
  planBirds,
  stepFlock,
} from './lawnBirds';
import type { LawnSprig } from './lifePlan';
import { birdGeometry } from './LotLife';

function lawn(n: number, seed = 11): LawnSprig[] {
  let s = seed;
  const r = (): number => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  return Array.from({ length: n }, () => ({
    x: 4 + r() * 30,
    z: 6 + r() * 36,
    s: 1,
    yaw: 0,
    c: 0,
  }));
}

describe('lawn birds', () => {
  it('plans one small group for a lawn, the same every time', () => {
    const tufts = lawn(400);
    const a = planBirds(tufts);
    expect(planBirds(tufts.map((t) => ({ ...t })))).toEqual(a);
    expect(a.length).toBeGreaterThanOrEqual(2);
    expect(a.length).toBeLessThanOrEqual(MAX_BIRDS);
    for (const b of a) {
      expect(b.c).toBeLessThan(BIRD_TINTS.length);
      // a group: all within a couple of metres of the first
      expect(Math.hypot(b.hx - (a[0]?.hx ?? 0), b.hz - (a[0]?.hz ?? 0))).toBeLessThan(1.3);
    }
    expect(planBirds([])).toEqual([]);
  });

  it('potters about its patch on the ground: short hops, never far, never in the air for long', () => {
    const [b] = planBirds(lawn(300));
    if (!b) throw new Error('no bird');
    const p = newBirdPose();
    let prev: { x: number; z: number } | null = null;
    let hops = 0;
    let pecks = 0;
    for (let t = 0; t < 90; t += 1 / 60) {
      groundPose(b, t, p);
      expect(Math.hypot(p.x - b.hx, p.z - b.hz)).toBeLessThanOrEqual(b.r + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThan(0.15);
      expect(p.flying).toBe(0);
      expect(Number.isFinite(p.yaw)).toBe(true);
      if (prev) expect(Math.hypot(p.x - prev.x, p.z - prev.z)).toBeLessThan(0.08);
      if (p.y > 0.01) hops++;
      if (p.pitch > 0.3) pecks++;
      prev = { x: p.x, z: p.z };
    }
    expect(hops).toBeGreaterThan(20);
    expect(pecks).toBeGreaterThan(20);
    // a pose depends only on the time
    const once = { ...groundPose(b, 33.3, newBirdPose()) };
    expect(groundPose(b, 33.3, newBirdPose())).toEqual(once);
  });

  it('flies up and away from the owner, and back down to where it was', () => {
    const from = { x: 10, z: 10, yaw: 0 };
    const p = newBirdPose();
    flightPose(from, 1, 0, 0, 0, p);
    expect([p.x, p.y, p.z]).toEqual([10, 0, 10]);
    expect(p.flying).toBe(0);
    flightPose(from, 1, 0, 1, 0, p);
    expect(p.x).toBeGreaterThan(15);
    expect(p.y).toBeGreaterThan(4);
    expect(p.flying).toBe(1);
  });

  it('is flushed when the owner walks up, stays away, and comes back once the owner has gone', () => {
    const birds = planBirds(lawn(300));
    const home = birds[0];
    if (!home) throw new Error('no bird');
    const flock = newFlock();
    const far = { x: home.hx + 20, z: home.hz };
    const near = { x: home.hx + FLUSH_RANGE * 0.5, z: home.hz };
    expect(stepFlock(flock, birds, 0, far)).toBe(0);
    expect(flock.state).toBe('ground');
    expect(stepFlock(flock, birds, 1, near)).toBe(0);
    expect(flock.state).toBe('off');
    // away from the user (who is on +x): toward -x
    expect(flock.ax).toBeLessThan(0);
    expect(stepFlock(flock, birds, 1 + FLIGHT / 2, near)).toBeCloseTo(0.5, 5);
    expect(stepFlock(flock, birds, 1 + FLIGHT, near)).toBe(1);
    expect(flock.state).toBe('away');
    // the user is still close: they stay away however long it is
    expect(stepFlock(flock, birds, 100, near)).toBe(1);
    expect(flock.state).toBe('away');
    // the user has walked off (and the least time away is over): back down they come
    expect(
      stepFlock(flock, birds, 100 + AWAY_MIN, { x: home.hx + RETURN_RANGE + 2, z: home.hz }),
    ).toBe(1);
    expect(flock.state).toBe('back');
    expect(stepFlock(flock, birds, 100 + AWAY_MIN + FLIGHT / 2, far)).toBeCloseTo(0.5, 5);
    expect(stepFlock(flock, birds, 100 + AWAY_MIN + FLIGHT, far)).toBe(0);
    expect(flock.state).toBe('ground');
    // nobody about (the overview): they stay down
    expect(stepFlock(flock, birds, 500, null)).toBe(0);
  });

  it('a sparrow is a small vertex-coloured geometry standing on the origin, freed with its mesh', () => {
    const g = birdGeometry();
    g.computeBoundingBox();
    const box = g.boundingBox;
    if (!box) throw new Error('no box');
    expect(box.min.y).toBeGreaterThanOrEqual(-0.001);
    expect(box.max.y).toBeLessThan(0.12);
    expect(box.max.z - box.min.z).toBeLessThan(0.2);
    expect(g.getAttribute('color').count).toBe(g.getAttribute('position').count);
    let disposed = false;
    g.addEventListener('dispose', () => {
      disposed = true;
    });
    g.dispose();
    expect(disposed).toBe(true);
  });
});
