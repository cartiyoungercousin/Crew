import { describe, expect, it } from 'vitest';
import { ndcX } from './screenPan';

describe('ndcX', () => {
  it('maps the left edge, the middle and the right edge to -1, 0 and 1', () => {
    expect(ndcX(0, 800)).toBe(-1);
    expect(ndcX(400, 800)).toBe(0);
    expect(ndcX(800, 800)).toBe(1);
  });

  it('is linear in between', () => {
    expect(ndcX(200, 800)).toBeCloseTo(-0.5);
    expect(ndcX(600, 800)).toBeCloseTo(0.5);
  });

  it('is null off screen, with no width, or for a bad number', () => {
    expect(ndcX(-1, 800)).toBeNull();
    expect(ndcX(801, 800)).toBeNull();
    expect(ndcX(10, 0)).toBeNull();
    expect(ndcX(Number.NaN, 800)).toBeNull();
  });
});
