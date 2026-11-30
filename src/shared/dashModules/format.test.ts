import { describe, expect, it } from 'vitest';
import {
  ageText,
  changeText,
  hourSpanText,
  percentText,
  reportedNote,
  tokenText,
  turnsText,
} from './format';

describe('numbers as words', () => {
  it('shows a dash for a missing figure, never a zero', () => {
    expect(tokenText(null)).toBe('—');
    expect(tokenText(184_000)).toBe('184k');
    expect(percentText(null)).toBe('—');
  });

  it('reads a rate with one decimal under ten percent', () => {
    expect(percentText(0)).toBe('0%');
    expect(percentText(0.032)).toBe('3.2%');
    expect(percentText(0.05)).toBe('5%');
    expect(percentText(0.18)).toBe('18%');
    expect(percentText(1)).toBe('100%');
  });

  it('reads a change', () => {
    expect(changeText({ pct: 0.124, dir: 'up' })).toBe('+12%');
    expect(changeText({ pct: -0.5, dir: 'down' })).toBe('-50%');
    expect(changeText({ pct: 0.052, dir: 'up' })).toBe('+5.2%');
    expect(changeText({ pct: 0, dir: 'flat' })).toBe('no change');
    expect(changeText({ pct: null, dir: null })).toBeNull();
  });

  it('reads an age', () => {
    expect(ageText(10_000)).toBe('just now');
    expect(ageText(4 * 60_000)).toBe('4m');
    expect(ageText(3 * 3_600_000 + 1)).toBe('3h');
    expect(ageText(2 * 86_400_000)).toBe('2d');
    expect(ageText(-5)).toBe('just now');
  });

  it('names an hour and counts turns', () => {
    expect(hourSpanText(14)).toBe('14:00 to 15:00');
    expect(hourSpanText(23)).toBe('23:00 to 00:00');
    expect(turnsText(1)).toBe('1 turn');
    expect(turnsText(12)).toBe('12 turns');
  });

  it('says how many turns reported tokens', () => {
    expect(reportedNote(6, 7)).toBe('6 of 7 turns reported tokens');
    expect(reportedNote(7, 7)).toBe('All 7 turns reported tokens');
    expect(reportedNote(0, 7)).toBe('No turn reported tokens');
    expect(reportedNote(0, 0)).toBe('No turns yet');
  });
});
