// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  blend,
  cell2,
  ellipse,
  fbm2,
  fingerprint,
  hash2,
  makePixels,
  meanRgb,
  mixRgb,
  noise2,
  rect,
  rgb,
  sample,
  seamRatio,
  shadeRgb,
} from './pixels';

describe('colour', () => {
  it('reads #rrggbb, #rgb and rgb()', () => {
    expect(rgb('#FF8000')).toEqual([255, 128, 0]);
    expect(rgb('#f80')).toEqual([255, 136, 0]);
    expect(rgb('rgb(10, 20, 30)')).toEqual([10, 20, 30]);
  });
  it('falls back to mid grey for anything it cannot read', () => {
    expect(rgb('not a colour')).toEqual([128, 128, 128]);
  });
  it('mixes and shades', () => {
    expect(mixRgb([0, 0, 0], [100, 200, 50], 0.5)).toEqual([50, 100, 25]);
    expect(shadeRgb([100, 100, 100], -1)).toEqual([0, 0, 0]);
    expect(shadeRgb([100, 100, 100], 1)).toEqual([255, 255, 255]);
  });
});

describe('noise', () => {
  it('is a function of its inputs only', () => {
    expect(hash2(3, 9, 7)).toBe(hash2(3, 9, 7));
    expect(noise2(1.3, 2.7, 5)).toBe(noise2(1.3, 2.7, 5));
    expect(fbm2(0.4, 0.9, 2, 4, 8, 8)).toBe(fbm2(0.4, 0.9, 2, 4, 8, 8));
  });

  it('stays inside [0, 1)', () => {
    for (let i = 0; i < 400; i++) {
      const h = hash2(i, i * 3, 11);
      const n = noise2(i * 0.37, i * 0.11, 3);
      const f = fbm2(i * 0.21, i * 0.07, 4, 4);
      for (const v of [h, n, f]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
      }
    }
  });

  it('tiles: the lattice repeats every period', () => {
    // one tile spans x, y in [0, 6): the value at x + 6 is the value at x
    for (const [x, y] of [
      [0.2, 0.7],
      [3.3, 5.1],
      [5.9, 0.05],
    ] as const) {
      expect(noise2(x + 6, y, 9, 6, 6)).toBeCloseTo(noise2(x, y, 9, 6, 6), 9);
      expect(noise2(x, y + 6, 9, 6, 6)).toBeCloseTo(noise2(x, y, 9, 6, 6), 9);
      expect(fbm2(x + 6, y, 9, 3, 6, 6)).toBeCloseTo(fbm2(x, y, 9, 3, 6, 6), 9);
    }
  });

  it('cell noise tiles and finds the nearest feature point', () => {
    const a = cell2(2.4, 1.1, 5, 4, 4);
    const b = cell2(2.4 + 4, 1.1 + 4, 5, 4, 4);
    expect(b.d1).toBeCloseTo(a.d1, 9);
    expect(a.d1).toBeLessThanOrEqual(a.d2);
    expect(a.id).toBeGreaterThanOrEqual(0);
    expect(a.id).toBeLessThan(1);
  });
});

describe('drawing', () => {
  it('wraps around the edges, so a stamp that leaves one side comes back on the other', () => {
    const p = makePixels(8, 8, [0, 0, 0]);
    blend(p, -1, 0, [200, 100, 50]);
    expect(sample(p, 7, 0)).toEqual([200, 100, 50]);
    blend(p, 8, 3, [10, 20, 30]);
    expect(sample(p, 0, 3)).toEqual([10, 20, 30]);
  });

  it('fills a rectangle and an ellipse', () => {
    const p = makePixels(32, 32, [0, 0, 0]);
    rect(p, 4, 4, 12, 12, [255, 255, 255]);
    expect(sample(p, 6, 6)).toEqual([255, 255, 255]);
    expect(sample(p, 14, 14)).toEqual([0, 0, 0]);
    ellipse(p, 24, 24, 5, 3, 0, [255, 0, 0]);
    expect(sample(p, 24, 24)[0]).toBeGreaterThan(200);
    expect(sample(p, 24, 12)[0]).toBe(0);
  });

  it('fingerprints the bytes: equal draws match, different draws differ', () => {
    const a = makePixels(16, 16, [10, 10, 10]);
    const b = makePixels(16, 16, [10, 10, 10]);
    expect(fingerprint(a)).toBe(fingerprint(b));
    rect(b, 2, 2, 5, 5, [200, 0, 0]);
    expect(fingerprint(a)).not.toBe(fingerprint(b));
  });

  it('reads a mean colour and measures a seam', () => {
    const flat = makePixels(16, 16, [40, 80, 120]);
    expect(meanRgb(flat)).toEqual([40, 80, 120]);
    expect(seamRatio(flat, 'x')).toBeLessThan(1.01);
    // a smooth ramp from dark to light does not meet itself at the wrap
    const ramp = makePixels(32, 4, [0, 0, 0]);
    for (let x = 0; x < 32; x++) rect(ramp, x, 0, x + 1, 4, [x * 8, x * 8, x * 8]);
    expect(seamRatio(ramp, 'x')).toBeGreaterThan(10);
    // a texture with a hard joint inside is no rougher at the wrap
    const joint = makePixels(32, 4, [0, 0, 0]);
    rect(joint, 16, 0, 32, 4, [250, 250, 250]);
    rect(joint, 0, 0, 16, 4, [0, 0, 0]);
    expect(seamRatio(joint, 'x')).toBeLessThanOrEqual(1.01);
  });
});
