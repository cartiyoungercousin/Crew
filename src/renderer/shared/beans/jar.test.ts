import { describe, expect, it } from 'vitest';
import { ellipsize, formatBeans, signed } from './format';
import {
  GLOW_DECAY_MS,
  GLOW_PER_BEAN,
  JAR_BEAN_SLOTS,
  JAR_FULL_BEANS,
  glowAfter,
  jarBeanCount,
  jarFill,
} from './jar';
import { ROLL_MS, Roller } from './rollup';

describe('jarFill: the log-scaled coffee jar', () => {
  it('is empty for an empty wallet, and only then', () => {
    expect(jarFill(0)).toBe(0);
    expect(jarFill(1)).toBeGreaterThan(0);
    expect(jarFill(-50)).toBe(0);
    expect(jarFill(Number.NaN)).toBe(0);
  });

  it('rises with every Bean and never passes full', () => {
    let last = 0;
    for (const b of [1, 5, 10, 18, 50, 100, 300, 1000, 5000, 12_000, JAR_FULL_BEANS, 90_000]) {
      const f = jarFill(b);
      expect(f).toBeGreaterThan(last - 1e-12);
      expect(f).toBeLessThanOrEqual(1);
      last = f;
    }
    expect(jarFill(JAR_FULL_BEANS)).toBe(1);
    expect(jarFill(1_000_000)).toBe(1);
  });

  it('is log-scaled: each tenfold step adds a similar slice, not ten times as much', () => {
    const a = jarFill(100) - jarFill(10);
    const b = jarFill(1000) - jarFill(100);
    const c = jarFill(10_000) - jarFill(1000);
    expect(a).toBeGreaterThan(0.1);
    expect(Math.abs(b - c)).toBeLessThan(0.1);
  });

  it('keeps room at the top: a thousand Beans is about half a jar, the first dozen is already visible', () => {
    expect(jarFill(1000)).toBeGreaterThan(0.45);
    expect(jarFill(1000)).toBeLessThan(0.65);
    expect(jarFill(12)).toBeGreaterThan(0.03);
    expect(jarFill(12_000)).toBeLessThan(0.95);
  });
});

describe('jarBeanCount', () => {
  it('shows nothing for nothing, a few for a little, every slot when full', () => {
    expect(jarBeanCount(0)).toBe(0);
    expect(jarBeanCount(jarFill(3))).toBeGreaterThanOrEqual(4);
    expect(jarBeanCount(1)).toBe(JAR_BEAN_SLOTS);
    expect(jarBeanCount(0.5)).toBe(JAR_BEAN_SLOTS / 2);
  });
});

describe('the glow', () => {
  it('fades linearly to nothing', () => {
    expect(glowAfter(1, 0)).toBe(1);
    expect(glowAfter(1, GLOW_DECAY_MS / 2)).toBeCloseTo(0.5, 5);
    expect(glowAfter(1, GLOW_DECAY_MS * 2)).toBe(0);
    expect(GLOW_PER_BEAN * 3).toBeGreaterThan(1);
  });
});

describe('formatBeans and signed', () => {
  it('groups thousands by hand and shortens the very large', () => {
    expect(formatBeans(0)).toBe('0');
    expect(formatBeans(18)).toBe('18');
    expect(formatBeans(1245)).toBe('1,245');
    expect(formatBeans(99_999)).toBe('99,999');
    expect(formatBeans(123_456)).toBe('123k');
    expect(formatBeans(2_500_000)).toBe('2.5M');
    expect(formatBeans(12.6)).toBe('13');
  });

  it('signs with a plus or a real minus', () => {
    expect(signed(18)).toBe('+18');
    expect(signed(-5)).toBe('−5');
    expect(signed(0)).toBe('0');
    expect(signed(1500)).toBe('+1,500');
  });

  it('shortens text on a word edge', () => {
    expect(ellipsize('fix login bug', 48)).toBe('fix login bug');
    const out = ellipsize('fix the login bug on the settings page when the cookie expires', 30);
    expect(out.length).toBeLessThanOrEqual(30);
    expect(out.endsWith('…')).toBe(true);
    expect(out).not.toMatch(/\s…$/);
  });
});

describe('Roller: the count that rolls up', () => {
  it('starts at its value, rolls to a new one over a short time, and ends exactly there', () => {
    const r = new Roller(100);
    expect(r.value(0)).toBe(100);
    r.setTarget(118, 1000);
    expect(r.isRolling(1000)).toBe(true);
    const mid = r.value(1000 + ROLL_MS / 2);
    expect(mid).toBeGreaterThan(100);
    expect(mid).toBeLessThan(118);
    expect(r.value(1000 + 5000)).toBe(118);
    expect(r.isRolling(1000 + 5000)).toBe(false);
  });

  it('never goes backwards while rising, and only shows whole numbers', () => {
    const r = new Roller(0);
    r.setTarget(250, 0);
    let last = 0;
    for (let t = 0; t <= 1200; t += 16) {
      const v = r.value(t);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
    expect(last).toBe(250);
  });

  it('carries on from where it is when a second arrival lands mid-roll', () => {
    const r = new Roller(0);
    r.setTarget(100, 0);
    const mid = r.value(300);
    r.setTarget(130, 300);
    expect(r.value(300)).toBe(mid);
    expect(r.value(300 + 5000)).toBe(130);
  });

  it('rolls down too (a purchase), and jumps when asked (reduced motion)', () => {
    const r = new Roller(500);
    r.setTarget(300, 0);
    expect(r.value(ROLL_MS / 2)).toBeLessThan(500);
    expect(r.value(ROLL_MS / 2)).toBeGreaterThan(300);
    r.setTarget(900, 10_000, true);
    expect(r.value(10_000)).toBe(900);
    expect(r.isRolling(10_000)).toBe(false);
  });
});
