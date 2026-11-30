import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeLocalDay, untilNextLook } from './localDay';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('the local day', () => {
  it('moves on at midnight, not an hour later, and again the next night', () => {
    vi.setSystemTime(new Date(2026, 11, 21, 22, 30));
    const days: string[] = [];
    const off = subscribeLocalDay(() => days.push(new Date().toTimeString().slice(0, 5)));
    vi.advanceTimersByTime(89 * 60_000);
    expect(days).toEqual([]);
    vi.advanceTimersByTime(61_000);
    expect(days).toEqual(['00:00']);
    vi.advanceTimersByTime(24 * 3_600_000);
    expect(days).toEqual(['00:00', '00:00']);
    off();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a clock that jumped over midnight (sleep, a long day when the clocks go back) is noticed within a minute', () => {
    vi.setSystemTime(new Date(2026, 11, 21, 12, 0));
    const seen = vi.fn();
    const off = subscribeLocalDay(seen);
    vi.setSystemTime(new Date(2026, 11, 22, 8, 0));
    vi.advanceTimersByTime(60_000);
    expect(seen).toHaveBeenCalledTimes(1);
    off();
  });

  it('never waits past the next midnight', () => {
    const lastSeconds = new Date(2026, 11, 21, 23, 59, 50).getTime();
    expect(untilNextLook(lastSeconds)).toBe(10_000);
    expect(untilNextLook(new Date(2026, 11, 21, 9, 0).getTime())).toBe(60_000);
  });
});
