import { describe, expect, it } from 'vitest';
import { formatWait } from './StatusLabel';

describe('formatWait', () => {
  it('formats minutes and seconds', () => {
    expect(formatWait(0)).toBe('0:00');
    expect(formatWait(42)).toBe('0:42');
    expect(formatWait(125.9)).toBe('2:05');
  });
  it('adds hours after an hour', () => {
    expect(formatWait(3700)).toBe('1:01:40');
  });
  it('never goes negative', () => {
    expect(formatWait(-5)).toBe('0:00');
  });
});
