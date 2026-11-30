import { describe, expect, it } from 'vitest';
import {
  areaPath,
  band,
  bandIndexAt,
  heatLevel,
  labelStride,
  linePath,
  meterLayout,
  linear,
  niceScale,
  niceStep,
  plotOf,
  sparkPoints,
  stackRects,
  tooltipLeft,
  yOf,
} from './chartMath';

describe('niceStep and niceScale', () => {
  it('rounds a step up to 1, 2 or 5 times a power of ten', () => {
    expect(niceStep(0.7)).toBe(1);
    expect(niceStep(1.2)).toBe(2);
    expect(niceStep(2.4)).toBe(5);
    expect(niceStep(5.1)).toBe(10);
    expect(niceStep(130)).toBe(200);
    expect(niceStep(0)).toBe(1);
    expect(niceStep(Number.NaN)).toBe(1);
  });

  it('makes an axis from 0 to a round top that holds the data', () => {
    const s = niceScale(23, 4);
    expect(s.max).toBe(30);
    expect(s.step).toBe(10);
    expect(s.ticks).toEqual([0, 10, 20, 30]);
    expect(niceScale(100, 4).ticks).toEqual([0, 50, 100]);
    expect(niceScale(100, 4).max).toBe(100);
  });

  it('keeps whole steps for counts, so the axis never says 2.5', () => {
    const s = niceScale(3, 4, true);
    expect(s.step).toBe(1);
    expect(s.ticks).toEqual([0, 1, 2, 3]);
    expect(s.ticks.every(Number.isInteger)).toBe(true);
    expect(niceScale(1, 4, true).step).toBe(1);
  });

  it('gives an empty chart a small axis instead of collapsing', () => {
    const s = niceScale(0, 4, true);
    expect(s.max).toBeGreaterThan(0);
    expect(s.ticks[0]).toBe(0);
    expect(s.ticks.length).toBeGreaterThan(1);
    expect(niceScale(Number.NaN).max).toBeGreaterThan(0);
  });

  it('never leaves the data above the top', () => {
    for (const v of [1, 7, 9.9, 10, 10.1, 99, 101, 1234, 56_789, 3_400_000]) {
      const s = niceScale(v, 4);
      expect(s.max).toBeGreaterThanOrEqual(v);
      expect(s.ticks.at(-1)).toBe(s.max);
    }
  });
});

describe('plotOf, linear and yOf', () => {
  it('subtracts the margins and never goes negative', () => {
    expect(plotOf({ width: 300, height: 120 }, { top: 8, right: 8, bottom: 20, left: 36 })).toEqual(
      {
        x: 36,
        y: 8,
        w: 256,
        h: 92,
      },
    );
    expect(plotOf({ width: 10, height: 10 }, { top: 8, right: 8, bottom: 20, left: 36 }).w).toBe(0);
  });

  it('maps a domain onto a range, and a flat domain onto the start', () => {
    const f = linear(0, 10, 100, 200);
    expect(f(0)).toBe(100);
    expect(f(5)).toBe(150);
    expect(linear(3, 3, 7, 9)(3)).toBe(7);
  });

  it('puts 0 on the baseline and the max at the top', () => {
    expect(yOf(0, 10, 80)).toBe(80);
    expect(yOf(10, 10, 80)).toBe(0);
    expect(yOf(5, 10, 80)).toBe(40);
    expect(yOf(99, 10, 80)).toBe(0); // clamped
    expect(yOf(1, 0, 80)).toBe(80);
  });
});

describe('bands', () => {
  it('centres a bar in its slot and never makes it wider than the cap', () => {
    const b = band(2, 10, 300);
    expect(b.cx).toBe(75);
    expect(b.x + b.w / 2).toBeCloseTo(75);
    expect(b.w).toBeLessThanOrEqual(36);
    expect(band(0, 2, 1000).w).toBe(36);
    expect(band(0, 200, 100).w).toBeGreaterThanOrEqual(1);
  });

  it('finds the slot under the pointer', () => {
    expect(bandIndexAt(0, 10, 300)).toBe(0);
    expect(bandIndexAt(29, 10, 300)).toBe(0);
    expect(bandIndexAt(30, 10, 300)).toBe(1);
    expect(bandIndexAt(300, 10, 300)).toBe(9);
    expect(bandIndexAt(-1, 10, 300)).toBe(-1);
    expect(bandIndexAt(301, 10, 300)).toBe(-1);
    expect(bandIndexAt(5, 0, 300)).toBe(-1);
  });

  it('stacks segments bottom first and they add up to the bar', () => {
    const rects = stackRects([2, 3, 5], 10, 100, 0);
    expect(rects.map((r) => r.h)).toEqual([20, 30, 50]);
    expect(rects[0]!.y).toBe(80);
    expect(rects[2]!.y).toBe(0);
    expect(stackRects([0, 4], 10, 100, 0)[0]!.h).toBe(0);
  });

  it('leaves a hairline between tall segments only', () => {
    const rects = stackRects([5, 5], 10, 100, 1);
    expect(rects[0]!.h).toBe(49);
    const thin = stackRects([0.2, 0.2], 10, 100, 1);
    expect(thin[0]!.h).toBeCloseTo(2);
  });

  it('thins the labels so they never touch', () => {
    expect(labelStride(7, 280, 28)).toBe(1);
    expect(labelStride(24, 600, 28)).toBe(2);
    expect(labelStride(30, 300, 20)).toBe(2);
    expect(labelStride(24, 240, 28)).toBe(3);
    expect(labelStride(1, 10, 28)).toBe(1);
  });
});

describe('lines and areas', () => {
  it('draws one run, and breaks the line at a gap', () => {
    expect(linePath([0, 10, 20], [5, 6, 7])).toBe('M0 5L10 6L20 7');
    expect(linePath([0, 10, 20, 30], [5, null, 7, 8])).toBe('M0 5M20 7L30 8');
    expect(linePath([], [])).toBe('');
  });

  it('fills under each unbroken run down to the baseline', () => {
    expect(areaPath([0, 10], [5, 6], 20)).toBe('M0 20L0 5L10 6L10 20Z');
    const two = areaPath([0, 10, 20, 30], [5, null, 7, 8], 20);
    expect(two.match(/Z/g)).toHaveLength(2);
    expect(areaPath([0], [null], 20)).toBe('');
  });

  it('spreads a sparkline over its box on a zero baseline, keeps nulls, and centres a flat zero series', () => {
    const p = sparkPoints([0, 5, 10], 100, 20, 0);
    expect(p.xs).toEqual([0, 50, 100]);
    expect(p.ys).toEqual([20, 10, 0]);
    expect(sparkPoints([0, 0, 0], 100, 20, 0).ys).toEqual([10, 10, 10]);
    expect(sparkPoints([3, 3, 3], 100, 20, 0).ys).toEqual([0, 0, 0]); // a flat 3 is as high as the data goes
    expect(sparkPoints([1, null, 3], 100, 20, 0).ys[1]).toBeNull();
    expect(sparkPoints([4], 100, 20).xs).toEqual([50]);
    expect(sparkPoints([], 100, 20)).toEqual({ xs: [], ys: [] });
  });
});

describe('heatLevel', () => {
  it('is nothing for nothing, and grows without letting one hot cell wash the rest out', () => {
    expect(heatLevel(0, 10)).toBe(0);
    expect(heatLevel(1, 100)).toBeGreaterThan(0.16);
    expect(heatLevel(10, 10)).toBe(1);
    expect(heatLevel(5, 10)).toBeGreaterThan(heatLevel(2, 10));
    expect(heatLevel(2, 0)).toBe(0);
    expect(heatLevel(50, 10)).toBe(1);
  });
});

describe('tooltipLeft', () => {
  it('centres on the point and stays inside the chart', () => {
    expect(tooltipLeft(100, 60, 300)).toBe(70);
    expect(tooltipLeft(5, 60, 300)).toBe(4);
    expect(tooltipLeft(298, 60, 300)).toBe(236);
  });
});

describe('meterLayout', () => {
  it('shares 100 between the segments by value, in order, with a gap between neighbours', () => {
    const [a, b] = meterLayout([3, 1], 0, 0) as { x: number; w: number }[];
    expect(a).toEqual({ x: 0, w: 75 });
    expect(b).toEqual({ x: 75, w: 25 });
    const [c, d] = meterLayout([1, 1], 1, 0) as { x: number; w: number }[];
    expect(c!.w).toBeCloseTo(49.5);
    expect(d!.x).toBeCloseTo(50.5);
    expect(d!.x + d!.w).toBeCloseTo(100);
  });

  it('has no segment for a value of 0, and none at all when everything is 0', () => {
    const out = meterLayout([2, 0, 2]);
    expect(out[1]).toBeNull();
    expect(out[0]).not.toBeNull();
    expect(meterLayout([0, 0, 0])).toEqual([null, null, null]);
    expect(meterLayout([])).toEqual([]);
  });

  it('keeps a small segment visible (one agent in error among thirty) and still fills the bar', () => {
    const out = meterLayout([29, 1], 0.8, 2.5) as { x: number; w: number }[];
    expect(out[1]!.w).toBeGreaterThanOrEqual(2.5);
    const end = out[1]!.x + out[1]!.w;
    expect(end).toBeCloseTo(100, 0);
  });
});
