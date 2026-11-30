import { describe, expect, it } from 'vitest';
import { periodSpec } from '@shared/dashModules/aggregates';
import { axisUnit, binTitle, bucketTitle, dayTitle, edgeText } from './modulesText';

const NOW = new Date(2026, 10, 23, 15, 30).getTime();

describe('modules text', () => {
  it('names a day and an hour', () => {
    expect(dayTitle(new Date(2026, 10, 17, 9).getTime())).toBe('Tue 17 Nov');
    const day = periodSpec('day', NOW);
    expect(bucketTitle(day.buckets[14]!, 'hour')).toBe('Today, 14:00 to 15:00');
    expect(bucketTitle(day.buckets[23]!, 'hour')).toBe('Today, 23:00 to 00:00');
    const week = periodSpec('week', NOW);
    expect(bucketTitle(week.buckets[6]!, 'day')).toBe('Mon 23 Nov');
  });

  it('writes the histogram edges short', () => {
    expect(
      [15_000, 30_000, 60_000, 120_000, 600_000, 1_800_000, 3_600_000, 7_200_000].map(edgeText),
    ).toEqual(['15s', '30s', '1m', '2m', '10m', '30m', '1h', '2h']);
  });

  it('titles a bin: under the first edge, between two, or the open last one', () => {
    expect(binTitle({ from: 0, to: 15_000, count: 0 })).toBe('Under 15s');
    expect(binTitle({ from: 30_000, to: 60_000, count: 0 })).toBe('30s to 1m');
    expect(binTitle({ from: 7_200_000, to: Infinity, count: 0 })).toBe('2h or longer');
  });

  it('draws a time axis in seconds for short turns and minutes for long ones', () => {
    expect(axisUnit(90_000)).toEqual({ div: 1000, suffix: 's' });
    expect(axisUnit(600_000)).toEqual({ div: 60_000, suffix: 'm' });
  });
});
