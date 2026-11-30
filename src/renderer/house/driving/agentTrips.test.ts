// When agents borrow a vehicle, which one and who goes.

import { describe, expect, it } from 'vitest';
import {
  OWNERS_REACH,
  mayStart,
  mostTrips,
  nextTripIn,
  pickRiders,
  vehiclesToTry,
  type IdleAgent,
} from './agentTrips';

const rng = (seed: number) => (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const agent = (id: string, over: Partial<IdleAgent> = {}): IdleAgent => ({
  id,
  hands: true,
  small: false,
  level: 0,
  x: 10,
  z: 10,
  ...over,
});
const ok = { hour: 14, reducedMotion: false, out: 0, most: 1 };

describe('when', () => {
  it('is seen in a ten-minute visit and never one after the other', () => {
    const r = rng(3);
    for (let i = 0; i < 200; i++) {
      const first = nextTripIn(true, r);
      expect(first).toBeGreaterThanOrEqual(45);
      expect(first).toBeLessThanOrEqual(180);
      expect(nextTripIn(false, r)).toBeGreaterThanOrEqual(150);
    }
  });

  it('not at night, not with reduced motion, one at a time, two at the biggest houses', () => {
    expect(mayStart(ok)).toBe(true);
    expect(mayStart({ ...ok, hour: 2 })).toBe(false);
    expect(mayStart({ ...ok, hour: 23.5 })).toBe(false);
    expect(mayStart({ ...ok, reducedMotion: true })).toBe(false);
    expect(mayStart({ ...ok, out: 1 })).toBe(false);
    expect(mostTrips('cottage')).toBe(1);
    expect(mostTrips('villa')).toBe(1);
    expect(mostTrips('castle')).toBe(2);
  });
});

describe('which vehicle', () => {
  const cars = ['a', 'b', 'c'].map((uid, i) => ({ uid, home: { x: i * 20, z: 0 } }));

  it('never the one the owner stands beside, and the last one only when there is no other', () => {
    const r = rng(5);
    for (let i = 0; i < 50; i++) {
      const list = vehiclesToTry(cars, { x: OWNERS_REACH - 1, z: 0 }, 'b', r);
      expect(list.map((c) => c.uid)).toEqual(['c', 'b']);
    }
    expect(vehiclesToTry([cars[0]!], null, 'a', r)).toHaveLength(1);
  });
});

describe('who', () => {
  it('somebody with hands drives; a cat or a dog only comes along, where there is a seat', () => {
    const r = rng(11);
    const at = { x: 12, z: 10 };
    expect(pickRiders([agent('cat', { hands: false })], at, 2, r)).toBeNull();
    let company = 0;
    for (let i = 0; i < 200; i++) {
      const p = pickRiders([agent('cat', { hands: false }), agent('mika')], at, 2, r)!;
      expect(p.driver).toBe('mika');
      if (p.passenger) company++;
      expect(pickRiders([agent('cat', { hands: false }), agent('mika')], at, 1, r)!.passenger).toBe(
        null,
      );
    }
    expect(company).toBeGreaterThan(40);
    expect(company).toBeLessThan(130);
  });

  it('somebody with short arms leaves the bicycle to the others', () => {
    const r = rng(13);
    const both = [agent('buddy', { small: true }), agent('mika', { x: 30 })];
    expect(pickRiders(both, { x: 12, z: 10 }, 1, r, false)!.driver).toBe('mika');
    expect(pickRiders(both, { x: 12, z: 10 }, 1, r, true)!.driver).toBe('buddy');
    expect(pickRiders(both.slice(0, 1), { x: 12, z: 10 }, 1, r, false)).toBeNull();
  });

  it('prefers who is near: a floor away counts as far', () => {
    const r = rng(12);
    let up = 0;
    for (let i = 0; i < 100; i++)
      if (
        pickRiders([agent('up', { level: 2 }), agent('here')], { x: 12, z: 10 }, 1, r)!.driver ===
        'up'
      )
        up++;
    expect(up).toBe(0);
  });
});
