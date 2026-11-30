import { describe, expect, it } from 'vitest';
import { stepToward } from './HouseScene';

describe('the house climbs back after an automatic step down', () => {
  it('one level at a time, never above the owner’s setting', () => {
    expect(stepToward('off', 'high')).toBe('low');
    expect(stepToward('low', 'high')).toBe('high');
    expect(stepToward('high', 'high')).toBeNull();
    expect(stepToward('off', 'low')).toBe('low');
    expect(stepToward('low', 'low')).toBeNull();
    expect(stepToward('off', 'off')).toBeNull();
  });
});
