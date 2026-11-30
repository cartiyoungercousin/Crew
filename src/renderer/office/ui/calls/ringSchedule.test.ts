import { describe, expect, it } from 'vitest';
import { chirpTimes } from './ringSchedule';

describe('chirpTimes', () => {
  it('rings a few times, evenly spaced, then stops', () => {
    expect(chirpTimes()).toEqual([0, 3000, 6000, 9000]);
    expect(chirpTimes(2, 500)).toEqual([0, 500]);
    expect(chirpTimes(0)).toEqual([]);
  });
});
