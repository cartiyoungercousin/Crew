import { describe, expect, it } from 'vitest';
import { FrameLog, percentile, summarize } from './frameLog';

describe('frame log', () => {
  it('nearest-rank percentiles on a sorted list', () => {
    const s = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(s, 0.5)).toBe(50);
    expect(percentile(s, 0.95)).toBe(95);
    expect(percentile(s, 0.99)).toBe(99);
    expect(percentile(s, 1)).toBe(100);
    expect(percentile([], 0.5)).toBe(0);
  });

  it('summarises and counts frames over the budget', () => {
    const r = summarize([16, 16, 17, 40, 16, 70], 33);
    expect(r.count).toBe(6);
    expect(r.over).toBe(2);
    expect(r.max).toBe(70);
    expect(r.p50).toBe(16);
  });

  it('an empty summary is all zeros', () => {
    expect(summarize([])).toMatchObject({ count: 0, mean: 0, p95: 0, max: 0, over: 0 });
  });

  it('keeps only the most recent samples, oldest first', () => {
    const log = new FrameLog(4);
    for (let i = 1; i <= 6; i++) log.record(i, i * 10);
    expect(log.gapSamples()).toEqual([3, 4, 5, 6]);
    expect(log.workSamples(2)).toEqual([50, 60]);
    expect(log.total).toBe(6);
  });

  it('a hitch shows in max and in the over count, not in p95', () => {
    const log = new FrameLog(512);
    for (let i = 0; i < 300; i++) log.record(i === 150 ? 120 : 16.7, 2);
    const { gap } = log.summary();
    expect(gap.over).toBe(1);
    expect(gap.max).toBe(120);
    expect(gap.p95).toBeCloseTo(16.7, 1);
  });

  it('clear resets', () => {
    const log = new FrameLog(8);
    log.record(1, 1);
    log.clear();
    expect(log.gapSamples()).toEqual([]);
    expect(log.total).toBe(0);
  });
});
