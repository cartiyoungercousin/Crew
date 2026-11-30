import { describe, expect, it } from 'vitest';
import {
  formatResetTime,
  isModelLimit,
  resetsAtToMs,
  usageLimitLabel,
  usageLimitNote,
} from './usageLimit';

const at = (y: number, mo: number, d: number, h: number, mi: number) =>
  new Date(y, mo - 1, d, h, mi).getTime();

describe('formatResetTime', () => {
  it('shows just the clock time for later today', () => {
    expect(formatResetTime(at(2026, 11, 18, 15, 5), at(2026, 11, 18, 9, 0))).toBe('15:05');
  });

  it('adds the weekday for another day', () => {
    expect(formatResetTime(at(2026, 11, 20, 3, 40), at(2026, 11, 18, 9, 0))).toBe('Fri 03:40');
  });
});

describe('usageLimitLabel / usageLimitNote', () => {
  const now = at(2026, 11, 18, 9, 0);
  it('fits the head label (40 characters) even with a weekday', () => {
    expect(usageLimitLabel(undefined, now)).toBe('Usage limit reached');
    const label = usageLimitLabel(at(2026, 11, 20, 15, 40), now);
    expect(label).toBe('Usage limit reached · resets Fri 15:40');
    expect(label.length).toBeLessThanOrEqual(40);
  });

  it('the chat note says it will not retry', () => {
    expect(usageLimitNote(at(2026, 11, 18, 14, 0), now)).toBe(
      'Usage limit reached. It resets 14:00. Crew will not retry on its own; send a message when you want to continue.',
    );
    expect(usageLimitNote(undefined, now)).toMatch(/^Usage limit reached\. Crew will not retry/);
  });
});

describe('resetsAtToMs', () => {
  it('converts epoch seconds and leaves milliseconds alone', () => {
    expect(resetsAtToMs(1795428000)).toBe(1795428000000);
    expect(resetsAtToMs(1795428000000)).toBe(1795428000000);
  });

  it('rejects anything that is not a positive number', () => {
    for (const bad of [undefined, null, '1795428000', 0, -5, NaN, Infinity]) {
      expect(resetsAtToMs(bad), String(bad)).toBeUndefined();
    }
  });
});

describe('isModelLimit', () => {
  it('knows the limits one model family hits alone', () => {
    expect(isModelLimit('seven_day_opus')).toBe(true);
    expect(isModelLimit('seven_day_sonnet')).toBe(true);
  });
  it('leaves the whole-plan limits alone', () => {
    for (const type of ['five_hour', 'seven_day', 'overage', 'primary', '', undefined])
      expect(isModelLimit(type)).toBe(false);
  });
});
