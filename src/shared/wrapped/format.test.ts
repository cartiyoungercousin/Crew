import { describe, expect, it } from 'vitest';
import {
  agentTimeText,
  cardFileName,
  compactCount,
  dayText,
  exactCount,
  hourSpan,
  plural,
  rangeText,
} from './format';
import { periodBounds } from './periods';

const at = (d: number, h = 12, month = 10, year = 2026) => new Date(year, month, d, h).getTime();

describe('compact counts', () => {
  it('writes small numbers whole and larger ones with a unit', () => {
    expect(compactCount(0)).toBe('0');
    expect(compactCount(842)).toBe('842');
    expect(compactCount(1000)).toBe('1k');
    expect(compactCount(9_940)).toBe('9.9k');
    expect(compactCount(184_000)).toBe('184k');
    expect(compactCount(12_400_000)).toBe('12.4M');
    expect(compactCount(12_000_000)).toBe('12M');
    expect(compactCount(124_300_000)).toBe('124M');
    expect(compactCount(1_240_000_000)).toBe('1.2B');
    expect(compactCount(12_400_000_000)).toBe('12.4B');
  });

  it('never rounds up to "1000k": it carries into the next unit', () => {
    expect(compactCount(999_960)).toBe('1M');
    expect(compactCount(999_400)).toBe('999k');
    expect(compactCount(999_960_000)).toBe('1B');
  });

  it('is "0" for anything that is not a positive number', () => {
    for (const bad of [-5, Number.NaN, Number.POSITIVE_INFINITY])
      expect(compactCount(bad)).toBe('0');
  });

  it('an exact count has thousands separators', () => {
    expect(exactCount(12_400_000)).toBe('12,400,000');
    expect(exactCount(7)).toBe('7');
    expect(exactCount(Number.NaN)).toBe('0');
  });
});

describe('agent time', () => {
  it('reads in minutes, then hours', () => {
    expect(agentTimeText(0)).toBe('0 min');
    expect(agentTimeText(30_000)).toBe('under a minute');
    expect(agentTimeText(42 * 60_000)).toBe('42 min');
    expect(agentTimeText(3.5 * 3_600_000)).toBe('3.5 h');
    expect(agentTimeText(3 * 3_600_000)).toBe('3 h');
    expect(agentTimeText(37.4 * 3_600_000)).toBe('37 h');
    expect(agentTimeText(1204 * 3_600_000)).toBe('1,204 h');
  });
});

describe('the busiest hour', () => {
  it('names the hour as a span, with one am or pm when both ends share it', () => {
    expect(hourSpan(14)).toBe('2–3 pm');
    expect(hourSpan(9)).toBe('9–10 am');
    expect(hourSpan(11)).toBe('11 am–12 pm');
    expect(hourSpan(23)).toBe('11 pm–12 am');
    expect(hourSpan(0)).toBe('12–1 am');
    expect(hourSpan(12)).toBe('12–1 pm');
  });
});

describe('dates', () => {
  it('names a day', () => {
    expect(dayText('2026-11-18')).toBe('Wed 18 Nov');
    expect(dayText('nonsense')).toBe('nonsense');
  });

  it('a full week reads as a span, across months and years too', () => {
    const now = at(25);
    const week = { period: 'week' as const, partial: false, ...periodBounds('week', now) };
    expect(rangeText(week, now)).toBe('23–29 Nov 2026');
    const cross = at(30, 12, 8); // Wednesday 30 September: the week is Mon 28 Sep to Sun 4 Oct
    const w2 = { period: 'week' as const, partial: false, ...periodBounds('week', cross) };
    expect(rangeText(w2, cross)).toBe('28 Sep – 4 Oct 2026');
    const ny = at(30, 12, 11); // Wednesday 30 December: 28 Dec to 3 Jan
    const w3 = { period: 'week' as const, partial: false, ...periodBounds('week', ny) };
    expect(rangeText(w3, ny)).toBe('28 Dec 2026 – 3 Jan 2027');
  });

  it('a month is its name, All time says since when', () => {
    const now = at(25);
    expect(rangeText({ period: 'month', partial: false, ...periodBounds('month', now) }, now)).toBe(
      'November 2026',
    );
    expect(rangeText({ period: 'all', partial: false, from: at(4, 0), to: at(26, 0) }, now)).toBe(
      'Since 4 Nov 2026',
    );
  });

  it('a month the history could not cover names the days it did', () => {
    const now = at(25);
    const month = periodBounds('month', now);
    expect(rangeText({ period: 'month', partial: true, from: at(9, 0), to: month.to }, now)).toBe(
      '9–25 Nov 2026',
    );
    expect(rangeText({ period: 'month', partial: true, from: at(25, 0), to: month.to }, now)).toBe(
      '25 Nov 2026',
    );
  });

  it('builds a file name from the period and the day', () => {
    expect(cardFileName('This week', at(23), false)).toBe('crew-wrapped-this-week-2026-11-23.png');
    expect(cardFileName('All time', at(3), true)).toBe(
      'crew-wrapped-all-time-2026-11-03-portrait.png',
    );
  });

  it('plural keeps the words plain', () => {
    expect(plural(1, 'turn')).toBe('turn');
    expect(plural(2, 'turn')).toBe('turns');
    expect(plural(0, 'agent')).toBe('agents');
  });
});
