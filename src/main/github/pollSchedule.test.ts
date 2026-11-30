import { describe, expect, it } from 'vitest';
import { MAX_BACKOFF_MS, POLL_INTERVAL_MS, PollSchedule, backoffDelay } from './pollSchedule';

const MIN = 60_000;

describe('backoff', () => {
  it('is 5 minutes when all is well, then 10, 20, 40, and an hour at most', () => {
    expect(POLL_INTERVAL_MS).toBe(5 * MIN);
    expect([0, 1, 2, 3, 4, 5, 50].map((n) => backoffDelay(n) / MIN)).toEqual([
      5, 10, 20, 40, 60, 60, 60,
    ]);
    expect(MAX_BACKOFF_MS).toBe(60 * MIN);
  });
});

describe('PollSchedule', () => {
  it('a repo never asked is due; after an answer it is due again 5 minutes later', () => {
    const s = new PollSchedule();
    expect(s.due('a/b', 0)).toBe(true);
    s.succeeded('a/b', 1000);
    expect(s.due('a/b', 1000 + 5 * MIN - 1)).toBe(false);
    expect(s.due('a/b', 1000 + 5 * MIN)).toBe(true);
  });

  it('backs off on errors and recovers on an answer', () => {
    const s = new PollSchedule();
    s.failed('a/b', 0);
    expect(s.failures('a/b')).toBe(1);
    expect(s.due('a/b', 10 * MIN - 1)).toBe(false);
    expect(s.due('a/b', 10 * MIN)).toBe(true);
    s.failed('a/b', 10 * MIN);
    expect(s.due('a/b', 10 * MIN + 20 * MIN - 1)).toBe(false);
    s.succeeded('a/b', 30 * MIN);
    expect(s.failures('a/b')).toBe(0);
    expect(s.due('a/b', 35 * MIN)).toBe(true);
  });

  it('repos are independent', () => {
    const s = new PollSchedule();
    s.failed('a/b', 0);
    expect(s.due('c/d', 1)).toBe(true);
    s.forget('a/b');
    expect(s.due('a/b', 1)).toBe(true);
  });
});
