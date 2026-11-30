import { describe, expect, it } from 'vitest';
import { floorMetres } from '../themePaint';
import {
  FIREFLY_COUNT,
  FX_FADE_SECONDS,
  FX_LOOKS,
  approach,
  layoutFireflies,
} from './treehouseModel';

describe('the fireflies of the Treehouse Office', () => {
  it('are the same every time for a room of a size (seeded)', () => {
    expect(layoutFireflies(8.6, 6.5)).toEqual(layoutFireflies(8.6, 6.5));
    expect(layoutFireflies(8.6, 6.5)).not.toEqual(layoutFireflies(17.2, 13));
    expect(layoutFireflies(8.6, 6.5)).toHaveLength(FIREFLY_COUNT);
  });

  it('stay inside the room, above the floor and under the wall tops, at every room size', () => {
    for (const [w, d] of [
      [6, 5],
      [8.6, 6.5],
      [12.2, 9],
      [17.2, 13],
    ] as const) {
      for (const f of layoutFireflies(w, d)) {
        expect(f.x).toBeGreaterThan(0.3);
        expect(f.x).toBeLessThan(w);
        expect(f.z).toBeGreaterThan(0.3);
        expect(f.z).toBeLessThan(d);
        // a firefly never wanders out of the room: its home plus its wander radius stays inside
        expect(f.x - f.radius * 1.6).toBeGreaterThan(-0.6);
        expect(f.y).toBeGreaterThan(0.4);
        expect(f.y).toBeLessThan(2.7);
        expect(f.radius).toBeGreaterThan(0);
        expect(f.blink).toBeGreaterThan(2);
      }
    }
  });

  it('gather under the canopy by the two walls: most of them are high, near a wall', () => {
    const flies = layoutFireflies(12, 9);
    const high = flies.filter((f) => f.y > 1.25 && (f.x < 1.6 || f.z < 1.6));
    expect(high.length / flies.length).toBeGreaterThan(0.4);
  });

  it('follow the time of day: dapples by day, fireflies by night, a few at golden hour', () => {
    expect(FX_LOOKS.day.night).toBe(0);
    expect(FX_LOOKS.morning.night).toBe(0);
    expect(FX_LOOKS.night.night).toBe(1);
    expect(FX_LOOKS.golden.night).toBeGreaterThan(0);
    expect(FX_LOOKS.golden.night).toBeLessThan(0.3);
    expect(FX_LOOKS.day.day).toBe(1);
    // the moonlit dapples are faint: they must never read as stains
    expect(FX_LOOKS.night.day).toBeLessThanOrEqual(0.08);
  });

  it('fades between them over the time the lighting takes', () => {
    expect(FX_FADE_SECONDS).toBe(4);
    let v = 0;
    for (let i = 0; i < 20; i++) v = approach(v, 1, 1 / FX_FADE_SECONDS, 0.1);
    expect(v).toBeCloseTo(0.5, 6);
    for (let i = 0; i < 40; i++) v = approach(v, 1, 1 / FX_FADE_SECONDS, 0.1);
    expect(v).toBe(1);
    expect(approach(1, 0, 0.25, 100)).toBe(0);
    expect(approach(0.5, 0.5, 1, 1)).toBe(0.5);
  });
});

describe('the Treehouse floor', () => {
  it('has a repeat size, so its boards tile', () => {
    expect(
      floorMetres({ pattern: 'boards', color: '#000000', accent: '#000000', edge: '#000000' }),
    ).toBe(2);
  });
});
