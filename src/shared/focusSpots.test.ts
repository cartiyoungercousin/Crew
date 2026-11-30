import { describe, expect, it } from 'vitest';
import { spotAround, veilMask } from './focusSpots';

describe('focus veil mask', () => {
  it('has no mask when nobody needs you (the whole room stays veiled)', () => {
    expect(veilMask([])).toBe('');
  });

  it('makes one soft hole per spot with rounded pixels', () => {
    const mask = veilMask([
      { x: 100.4, y: 200.6, r: 100 },
      { x: 400, y: 300, r: 80 },
    ]);
    expect(mask).toBe(
      'radial-gradient(circle at 100px 201px, transparent 62px, black 100px), radial-gradient(circle at 400px 300px, transparent 50px, black 80px)',
    );
  });

  it('centres a spot between the head and the feet, and never makes it tiny', () => {
    const spot = spotAround({ x: 300, y: 100 }, { x: 300, y: 260 });
    expect(spot.x).toBe(300);
    expect(spot.y).toBe(180);
    expect(spot.r).toBeGreaterThanOrEqual(72);
    expect(spotAround({ x: 0, y: 0 }, { x: 0, y: 1 }).r).toBe(72);
  });
});
