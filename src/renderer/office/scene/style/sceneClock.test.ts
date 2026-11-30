import { describe, expect, it } from 'vitest';
import { LIGHTING_PRESETS } from '../../../shared/theme/sceneTokens';
import {
  CLOCK_EVALUATE_MS,
  DRIFT_EVALUATE_MS,
  GOLDEN_HOUR,
  INTRO_HOLD_MS,
  INTRO_MAX_MS,
  INTRO_MIN_MS,
  SKY_MODE_HOURS,
  SceneClock,
  arc,
  driftMsFor,
  introDone,
  introHour,
  introTotalMs,
  planIntro,
  smootherstep,
  wrapHour,
} from './sceneClock';
import { blendAt, periodFor, presetFor } from './timeOfDay';

function testClock(real = 22) {
  const state = { now: 1_000_000, real };
  const clock = new SceneClock({ now: () => state.now, realHour: () => state.real });
  return { clock, state };
}

describe('the clock arithmetic', () => {
  it('wraps hours and goes the short way round', () => {
    expect(wrapHour(25)).toBe(1);
    expect(wrapHour(-1)).toBe(23);
    expect(wrapHour(Number.NaN)).toBe(12);
    expect(arc(17.5, 22)).toBeCloseTo(4.5);
    expect(arc(17.5, 13)).toBeCloseTo(-4.5);
    expect(arc(17.5, 8)).toBeCloseTo(-9.5); // back through the afternoon, not forward through the night
    expect(arc(17.5, 3)).toBeCloseTo(9.5); // forward through dusk and the night
    expect(arc(23, 1)).toBeCloseTo(2);
  });

  it('eases with a smootherstep: 0 to 1, flat at both ends, never turning back', () => {
    expect(smootherstep(0)).toBe(0);
    expect(smootherstep(1)).toBe(1);
    expect(smootherstep(-1)).toBe(0);
    expect(smootherstep(2)).toBe(1);
    expect(smootherstep(0.001)).toBeLessThan(1e-6); // no kink as it starts
    expect(1 - smootherstep(0.999)).toBeLessThan(1e-6); // nor as it settles
    let last = 0;
    for (let t = 0; t <= 1; t += 0.001) {
      const v = smootherstep(t);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });
});

describe('the first-run golden-hour intro', () => {
  it('has none with reduced motion, or when it already is golden hour', () => {
    expect(planIntro(0, 22, true)).toBeNull();
    expect(planIntro(0, GOLDEN_HOUR, false)).toBeNull();
    expect(planIntro(0, GOLDEN_HOUR + 0.01, false)).toBeNull();
  });

  it('opens at golden hour and holds it before drifting', () => {
    const plan = planIntro(0, 22, false)!;
    expect(plan.fromHour).toBe(GOLDEN_HOUR);
    expect(blendAt(GOLDEN_HOUR)).toMatchObject({ a: 'golden', k: 0, name: 'golden' });
    expect(introHour(plan, 0, 22)).toBeCloseTo(GOLDEN_HOUR);
    expect(introHour(plan, INTRO_HOLD_MS - 1, 22)).toBeCloseTo(GOLDEN_HOUR);
  });

  it('drifts for a few minutes, longer the farther the sun has to go, within bounds', () => {
    expect(driftMsFor(0.2)).toBe(INTRO_MIN_MS);
    expect(driftMsFor(4.5)).toBeCloseTo(202_500);
    expect(driftMsFor(-9.5)).toBe(INTRO_MAX_MS);
    for (const real of [0, 3, 8, 13, 16, 19, 22]) {
      const plan = planIntro(0, real, false)!;
      const total = introTotalMs(plan);
      expect(total, `real ${real}`).toBeGreaterThanOrEqual(INTRO_HOLD_MS + INTRO_MIN_MS);
      expect(total, `real ${real}`).toBeLessThanOrEqual(INTRO_HOLD_MS + INTRO_MAX_MS);
    }
  });

  it('moves monotonically and ends exactly on the real time, the short way round', () => {
    for (const real of [22, 13, 8, 3, 19.25, 16.5]) {
      const plan = planIntro(0, real, false)!;
      const total = introTotalMs(plan);
      const dir = Math.sign(arc(GOLDEN_HOUR, real));
      let last = GOLDEN_HOUR;
      let travelled = 0;
      for (let ms = 0; ms <= total; ms += 500) {
        const h = introHour(plan, ms, real);
        const step = arc(last, h);
        expect(step * dir, `real ${real} at ${ms}`).toBeGreaterThanOrEqual(-1e-9);
        // never a visible jump: half a second moves the sun by well under a tenth of an hour
        expect(Math.abs(step), `real ${real} at ${ms}`).toBeLessThan(0.05);
        travelled += Math.abs(step);
        last = h;
      }
      expect(introHour(plan, total, real)).toBeCloseTo(real, 9);
      expect(introDone(plan, total)).toBe(true);
      expect(travelled).toBeCloseTo(Math.abs(arc(GOLDEN_HOUR, real)), 3);
    }
  });

  it('passes through dusk on the way from golden hour to 22:00, and through the afternoon to 13:00', () => {
    const toNight = planIntro(0, 22, false)!;
    const seen = new Set<string>();
    for (let ms = 0; ms <= introTotalMs(toNight); ms += 1000)
      seen.add(blendAt(introHour(toNight, ms, 22)).a + '>' + blendAt(introHour(toNight, ms, 22)).b);
    expect(seen.has('golden>night')).toBe(true);
    const toDay = planIntro(0, 13, false)!;
    const names = new Set<string>();
    for (let ms = 0; ms <= introTotalMs(toDay); ms += 1000)
      names.add(periodFor(introHour(toDay, ms, 13)));
    expect([...names].sort()).toEqual(['day', 'golden']);
  });

  it('keeps following the real clock while it drifts', () => {
    const plan = planIntro(0, 22, false)!;
    const total = introTotalMs(plan);
    // four minutes of real time have passed by the end
    expect(introHour(plan, total, 22.07)).toBeCloseTo(22.07, 9);
  });
});

describe('SceneClock', () => {
  it('follows the real clock by default', () => {
    const { clock, state } = testClock(9.5);
    expect(clock.skyMode).toBe('clock');
    expect(clock.hour()).toBe(9.5);
    state.real = 10;
    expect(clock.hour()).toBe(10);
    expect(clock.drifting).toBe(false);
    expect(clock.evaluateEveryMs).toBe(CLOCK_EVALUATE_MS);
  });

  it('holds a fixed hour for the fixed sky modes', () => {
    const { clock } = testClock(3);
    for (const mode of ['golden', 'day', 'night'] as const) {
      clock.setMode(mode);
      expect(clock.hour()).toBe(SKY_MODE_HOURS[mode]);
    }
    expect(periodFor(SKY_MODE_HOURS.golden)).toBe('golden');
    expect(periodFor(SKY_MODE_HOURS.day)).toBe('day');
    expect(periodFor(SKY_MODE_HOURS.night)).toBe('night');
    // and a fixed sky never plays the intro
    expect(clock.startIntro(false)).toBe(false);
  });

  it('plays the intro: golden, a quick re-read while it drifts, then the real time and one call back', () => {
    const { clock, state } = testClock(22);
    let done = 0;
    const gen = clock.generation;
    expect(clock.startIntro(false)).toBe(true);
    clock.onIntroDone = () => done++;
    expect(clock.generation).toBeGreaterThan(gen); // the scenes snap or cross-fade to golden, not follow
    expect(clock.hour()).toBeCloseTo(GOLDEN_HOUR);
    expect(clock.drifting).toBe(true);
    expect(clock.evaluateEveryMs).toBe(DRIFT_EVALUATE_MS);
    state.now += INTRO_HOLD_MS + 60_000;
    const mid = clock.hour();
    expect(mid).toBeGreaterThan(GOLDEN_HOUR);
    expect(mid).toBeLessThan(22);
    state.now += INTRO_MAX_MS;
    expect(clock.hour()).toBe(22);
    expect(clock.drifting).toBe(false);
    expect(done).toBe(1);
    clock.hour();
    expect(done).toBe(1);
  });

  it('skips the intro with reduced motion', () => {
    const { clock } = testClock(13);
    expect(clock.startIntro(true)).toBe(false);
    expect(clock.hour()).toBe(13);
  });

  it('ends the intro when the owner picks a sky by hand', () => {
    const { clock } = testClock(22);
    let done = 0;
    clock.startIntro(false);
    clock.onIntroDone = () => done++;
    clock.setMode('night');
    expect(done).toBe(1);
    expect(clock.drifting).toBe(false);
    clock.setMode('clock');
    expect(clock.hour()).toBe(22); // straight back to the real time, no second intro
  });

  it('can replay the intro fast for captures, against a pretend hour', () => {
    const { clock, state } = testClock(9);
    expect(clock.debugIntro({ realHour: 22, speed: 40 })).toBe(true);
    const total = clock.introTotalMs();
    clock.debugSeek(total / 2);
    const h = clock.hour();
    expect(h).toBeGreaterThan(GOLDEN_HOUR);
    expect(h).toBeLessThan(22);
    state.now += total / 40 + 10;
    expect(clock.hour()).toBe(9); // over: the real clock again
  });
});

describe('the continuous day (blendAt)', () => {
  it('is a pure preset through the middle of each period and the period table decides the dominant one', () => {
    expect(blendAt(8)).toMatchObject({ a: 'morning', k: 0 });
    expect(blendAt(13)).toMatchObject({ a: 'day', k: 0 });
    expect(blendAt(17.5)).toMatchObject({ a: 'golden', k: 0 });
    expect(blendAt(23)).toMatchObject({ a: 'night', k: 0 });
    for (let h = 0; h < 24; h += 0.05) expect(blendAt(h).name, `${h}`).toBe(periodFor(h));
  });

  it('melts golden hour into night at dusk, with no jump from one minute to the next', () => {
    const dusk = blendAt(19);
    expect(dusk).toMatchObject({ a: 'golden', b: 'night' });
    expect(dusk.k).toBeCloseTo(0.5);
    const lum = (hex: string): number => parseInt(hex.slice(1), 16);
    let last = presetFor(blendAt(0)).background;
    for (let h = 0; h <= 24; h += 1 / 60) {
      const bg = presetFor(blendAt(h)).background;
      const a = lum(last);
      const b = lum(bg);
      for (const shift of [16, 8, 0]) {
        expect(Math.abs(((a >> shift) & 255) - ((b >> shift) & 255)), `at ${h}`).toBeLessThan(6);
      }
      last = bg;
    }
  });

  it('hands out the shared preset objects for a pure moment (no allocation)', () => {
    expect(presetFor(blendAt(13))).toBe(LIGHTING_PRESETS.day);
  });
});
