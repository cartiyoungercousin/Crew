import { describe, expect, it } from 'vitest';
import { footprintDiscs } from './footprintDiscs';

const covers = (discs: ReturnType<typeof footprintDiscs>, x: number, z: number) =>
  discs.some((d) => Math.hypot(d.x - x, d.z - z) <= d.r + 1e-9);

describe('footprintDiscs (floor pieces the player walks round)', () => {
  it('a squarish piece is one disc over its middle, as tall as a piece of furniture', () => {
    const discs = footprintDiscs({ minX: 0, maxX: 0.5, minZ: 0, maxZ: 0.45 }, 3);
    expect(discs).toHaveLength(1);
    expect(discs[0]).toMatchObject({ x: 0.25, z: 0.225, r: 0.25, y0: 3, y1: 4.2 });
  });

  it('a long piece is a row of overlapping discs from end to end, along its long side', () => {
    const piano = { minX: 1, maxX: 1.6, minZ: 2, maxZ: 3.5 };
    const discs = footprintDiscs(piano, 0);
    expect(discs.length).toBeGreaterThan(2);
    for (const d of discs) expect(d.x).toBeCloseTo(1.3);
    // its middle line is covered all the way, with no gap a player (0.25 m radius) could slip
    // through
    for (let z = 2.3; z <= 3.2; z += 0.05) expect(covers(discs, 1.3, z)).toBe(true);
    // and nothing sticks out past its ends
    expect(Math.min(...discs.map((d) => d.z - d.r))).toBeCloseTo(2);
    expect(Math.max(...discs.map((d) => d.z + d.r))).toBeCloseTo(3.5);
  });

  it('tiny clutter and broken rects are not in the way', () => {
    expect(footprintDiscs({ minX: 0, maxX: 0.05, minZ: 0, maxZ: 0.4 }, 0)).toEqual([]);
    expect(footprintDiscs({ minX: 0, maxX: Number.NaN, minZ: 0, maxZ: 1 }, 0)).toEqual([]);
  });
});
