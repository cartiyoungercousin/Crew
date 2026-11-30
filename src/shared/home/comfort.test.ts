import { describe, expect, it } from 'vitest';
import { homeComfort, roomComfort } from './comfort';
import { comfortMultiplier } from './economy';

describe('comfort', () => {
  it('repeats of the same item count 100%, 60%, 30%, 15%, then nothing', () => {
    const plants = (n: number) =>
      Array.from({ length: n }, () => ({ itemId: 'plant', comfort: 10 }));
    expect(roomComfort(plants(1))).toBe(10);
    expect(roomComfort(plants(2))).toBe(16);
    expect(roomComfort(plants(3))).toBe(19);
    expect(roomComfort(plants(4))).toBe(20.5);
    expect(roomComfort(plants(10))).toBe(20.5);
  });

  it('variety beats spam', () => {
    const varied = ['plant', 'lamp', 'rug', 'art'].map((itemId) => ({ itemId, comfort: 10 }));
    const spam = Array.from({ length: 4 }, () => ({ itemId: 'plant', comfort: 10 }));
    expect(roomComfort(varied)).toBeGreaterThan(roomComfort(spam));
  });

  it('ignores zero and negative comfort', () => {
    expect(
      roomComfort([
        { itemId: 'x', comfort: 0 },
        { itemId: 'y', comfort: -5 },
      ]),
    ).toBe(0);
  });

  it('home comfort is the area-weighted average (outdoor rooms count half)', () => {
    const r = homeComfort([
      {
        roomId: 'a',
        rect: { minX: 0, maxX: 10, minZ: 0, maxZ: 10 },
        outdoor: false,
        items: [{ itemId: 'p', comfort: 30 }],
      },
      { roomId: 'b', rect: { minX: 10, maxX: 20, minZ: 0, maxZ: 10 }, outdoor: true, items: [] },
    ]);
    expect(r.rooms).toEqual([
      { roomId: 'a', comfort: 30 },
      { roomId: 'b', comfort: 0 },
    ]);
    expect(r.home).toBe(20);
    expect(homeComfort([]).home).toBe(0);
  });

  it('the Beans bonus is 1 + min(0.2, comfort / 500)', () => {
    expect(comfortMultiplier(0)).toBe(1);
    expect(comfortMultiplier(50)).toBeCloseTo(1.1);
    expect(comfortMultiplier(100)).toBeCloseTo(1.2);
    expect(comfortMultiplier(10_000)).toBeCloseTo(1.2);
    expect(comfortMultiplier(Number.NaN)).toBe(1);
  });
});
