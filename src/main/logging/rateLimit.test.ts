import { describe, expect, it } from 'vitest';
import { LineLimiter } from './rateLimit';

describe('LineLimiter', () => {
  it('lets `max` lines through per window and drops the rest', () => {
    const limiter = new LineLimiter(3, 1000);
    expect([0, 1, 2, 3, 4].map((t) => limiter.allow(t))).toEqual([0, 0, 0, null, null]);
  });

  it('reports how many were dropped with the next line that gets through', () => {
    const limiter = new LineLimiter(2, 1000);
    limiter.allow(0);
    limiter.allow(1);
    limiter.allow(2);
    limiter.allow(3); // dropped
    expect(limiter.allow(1000)).toBe(2);
    expect(limiter.allow(1001)).toBe(0);
  });
});
