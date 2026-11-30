import { describe, expect, it } from 'vitest';
import { SEASONS, type Season } from './motion';
import { SPRITES } from './sprites';
import {
  layoutWeather,
  weatherAmount,
  weatherChoices,
  weatherCount,
  weatherParticle,
  weatherTint,
  WEATHER_FADE_IN,
  WEATHER_FADE_OUT,
  WEATHER_KINDS,
  WEATHER_MAX_PARTICLES,
  WEATHER_PER_DAY,
  WEATHER_SPECS,
  WEATHER_SUSPEND_FADE,
  WEATHER_TIMING,
  WeatherScheduler,
  type WeatherContext,
  type WeatherKind,
  type WeatherOut,
} from './weather';

const ctx = (over: Partial<WeatherContext> = {}): WeatherContext => ({
  allowed: true,
  season: 'summer',
  day: 1,
  ...over,
});

/** run for `seconds` in steps of dt: the kinds that started, and the seconds the weather was on */
function simulate(
  scheduler: WeatherScheduler,
  seconds: number,
  context: (t: number) => WeatherContext = () => ctx(),
  dt = 1,
): { started: { kind: WeatherKind; at: number }[]; wet: number } {
  const started: { kind: WeatherKind; at: number }[] = [];
  let wet = 0;
  for (let t = 0; t < seconds; t += dt) {
    const kind = scheduler.tick(dt, context(t));
    if (kind) started.push({ kind, at: t });
    if (scheduler.active) wet += dt;
  }
  return { started, wet };
}

describe('the particle caps', () => {
  it('draws at most WEATHER_MAX_PARTICLES sprites of any kind', () => {
    for (const kind of WEATHER_KINDS) {
      expect(WEATHER_SPECS[kind].count, kind).toBeLessThanOrEqual(WEATHER_MAX_PARTICLES);
      expect(layoutWeather(kind), kind).toHaveLength(WEATHER_SPECS[kind].count);
      // even when asked for more
      expect(layoutWeather(kind, 5000), kind).toHaveLength(WEATHER_MAX_PARTICLES);
    }
  });

  it('uses tiles that exist in the vignette atlas (so the batch draws them)', () => {
    for (const kind of WEATHER_KINDS)
      expect(SPRITES[WEATHER_SPECS[kind].sprite], kind).toBeDefined();
  });

  it('shows fewer sprites while the weather comes in and goes out, never more than the field', () => {
    expect(weatherCount(100, 0)).toBe(0);
    expect(weatherCount(100, 0.5)).toBe(50);
    expect(weatherCount(100, 1)).toBe(100);
    expect(weatherCount(100, 7)).toBe(100);
    expect(weatherCount(100, -1)).toBe(0);
  });

  it('is the same field every time (a seed, no randomness at draw time)', () => {
    expect(layoutWeather('rain')).toEqual(layoutWeather('rain'));
    expect(layoutWeather('rain')).not.toEqual(layoutWeather('snow'));
  });
});

describe('where a particle is', () => {
  const W = 1440;
  const H = 900;
  const out: WeatherOut = { x: 0, y: 0, scale: 1, rot: 0, alpha: 0 };

  it('stays inside the screen band (plus the lean of the wind and a little padding) at any time', () => {
    for (const kind of WEATHER_KINDS) {
      const spec = WEATHER_SPECS[kind];
      const lean = spec.slant * (H + 72) + spec.sway[0] * 1.4;
      for (const seed of layoutWeather(kind)) {
        for (const t of [0, 1.7, 33, 250.5, 4000]) {
          weatherParticle(spec, seed, t, W, H, 1, 1, out);
          expect(out.y, kind).toBeGreaterThanOrEqual(-37);
          expect(out.y, kind).toBeLessThanOrEqual(H + 37);
          expect(out.x, kind).toBeGreaterThanOrEqual(-lean - 1);
          expect(out.x, kind).toBeLessThanOrEqual(W + lean + 1);
        }
      }
    }
  });

  it('falls: later in time is lower on the screen, until it wraps to the top', () => {
    const spec = WEATHER_SPECS.rain;
    const seed = layoutWeather('rain')[3]!;
    const a: WeatherOut = { x: 0, y: 0, scale: 1, rot: 0, alpha: 0 };
    const b: WeatherOut = { x: 0, y: 0, scale: 1, rot: 0, alpha: 0 };
    weatherParticle(spec, seed, 10, W, H, 1, 1, a);
    weatherParticle(spec, seed, 10.02, W, H, 1, 1, b);
    expect(b.y).toBeGreaterThan(a.y);
  });

  it('is a pure function of the clock: the same inputs give the same picture', () => {
    const spec = WEATHER_SPECS.snow;
    const seed = layoutWeather('snow')[9]!;
    const a: WeatherOut = { x: 0, y: 0, scale: 1, rot: 0, alpha: 0 };
    const b: WeatherOut = { x: 0, y: 0, scale: 1, rot: 0, alpha: 0 };
    weatherParticle(spec, seed, 77.7, W, H, 1.2, 0.8, a);
    weatherParticle(spec, seed, 77.7, W, H, 1.2, 0.8, b);
    expect(a).toEqual(b);
  });

  it('is never brighter than its spec, and fades with the amount', () => {
    for (const kind of WEATHER_KINDS) {
      const spec = WEATHER_SPECS[kind];
      for (const seed of layoutWeather(kind)) {
        weatherParticle(spec, seed, 12.3, W, H, 1, 1, out);
        expect(out.alpha).toBeLessThanOrEqual(spec.alpha + 1e-9);
        const full = out.alpha;
        weatherParticle(spec, seed, 12.3, W, H, 1, 0.25, out);
        expect(out.alpha).toBeCloseTo(full * 0.25, 9);
      }
    }
  });

  it('leans a streak into the wind and keeps a flake upright', () => {
    const seed = layoutWeather('rain')[0]!;
    weatherParticle(WEATHER_SPECS.rain, seed, 5, W, H, 1, 1, out);
    expect(out.rot).toBeLessThan(0);
    weatherParticle(WEATHER_SPECS.snow, layoutWeather('snow')[0]!, 5, W, H, 1, 1, out);
    expect(out.rot).toBe(0);
  });

  it('tints from the day colour to the night one', () => {
    const rain = WEATHER_SPECS.rain;
    expect(weatherTint(rain, 0)).toBe(rain.tint.day);
    expect(weatherTint(rain, 1)).toBe(rain.tint.night);
    const mid = weatherTint(rain, 0.5);
    expect(mid).not.toBe(rain.tint.day);
    expect(mid).not.toBe(rain.tint.night);
  });
});

describe('the weather envelope', () => {
  const duration = 200;
  it('comes in, holds, goes out', () => {
    expect(weatherAmount(0, duration, 0)).toBe(0);
    expect(weatherAmount(WEATHER_FADE_IN / 2, duration, 0)).toBeGreaterThan(0);
    expect(weatherAmount(WEATHER_FADE_IN / 2, duration, 0)).toBeLessThan(1);
    expect(weatherAmount(duration / 2, duration, 0)).toBe(1);
    expect(weatherAmount(duration - WEATHER_FADE_OUT / 2, duration, 0)).toBeLessThan(1);
    expect(weatherAmount(duration, duration, 0)).toBe(0);
  });

  it('is held down by a closed gate and gone after the suspend fade', () => {
    expect(weatherAmount(100, duration, WEATHER_SUSPEND_FADE / 2)).toBeLessThan(1);
    expect(weatherAmount(100, duration, WEATHER_SUSPEND_FADE)).toBe(0);
  });
});

describe('which weather, when', () => {
  it('has snow only in winter', () => {
    for (const season of SEASONS) {
      const kinds = weatherChoices(season).map((c) => c.kind);
      expect(kinds.includes('snow'), season).toBe(season === 'winter');
      expect(kinds.includes('rain') || season === 'winter', season).toBe(true);
    }
  });

  it('never starts snow outside winter, over simulated years', () => {
    for (const season of SEASONS) {
      const scheduler = new WeatherScheduler(23);
      const { started } = simulate(
        scheduler,
        400 * 24 * 3600,
        (t) => ctx({ season, day: Math.floor(t / 86400) }),
        30,
      );
      expect(started.length, season).toBeGreaterThan(50);
      const kinds = new Set(started.map((s) => s.kind));
      if (season === 'winter') expect(kinds).toEqual(new Set(['snow', 'rain']));
      else expect(kinds, season).toEqual(new Set(['rain']));
    }
  });

  it('has mostly snow on a winter weather day', () => {
    const scheduler = new WeatherScheduler(5);
    const { started } = simulate(
      scheduler,
      900 * 24 * 3600,
      (t) => ctx({ season: 'winter', day: Math.floor(t / 86400) }),
      30,
    );
    const snow = started.filter((s) => s.kind === 'snow').length;
    expect(snow / started.length).toBeGreaterThan(0.6);
  });
});

describe('how often it is wet', () => {
  it('waits at least ten minutes of allowed time for the first weather day', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const scheduler = new WeatherScheduler(seed);
      const { started } = simulate(scheduler, 3 * 3600, () => ctx(), 1);
      expect(started[0]!.at).toBeGreaterThanOrEqual(WEATHER_TIMING.first[0] - 1);
      expect(started[0]!.at).toBeLessThanOrEqual(WEATHER_TIMING.first[1] + 2);
    }
  });

  it('is dry most of the time: a few minutes every hour or two, at most twice a day', () => {
    const scheduler = new WeatherScheduler(11);
    const days = 30;
    const day = 24 * 3600;
    const { started, wet } = simulate(
      scheduler,
      days * day,
      (t) => ctx({ day: Math.floor(t / day) }),
      5,
    );
    expect(started.length).toBeGreaterThan(days * 0.5);
    expect(wet / (days * day)).toBeLessThan(0.12);
    const perDay = new Map<number, number>();
    for (const s of started)
      perDay.set(Math.floor(s.at / day), (perDay.get(Math.floor(s.at / day)) ?? 0) + 1);
    for (const n of perDay.values()) expect(n).toBeLessThanOrEqual(WEATHER_PER_DAY);
    // gaps: the shortest allowed gap plus the shortest duration
    const gaps = started.slice(1).map((s, i) => s.at - started[i]!.at);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(
      WEATHER_TIMING.every[0] + WEATHER_TIMING.duration[0] - 10,
    );
  });

  it('lasts between two and a half and seven minutes', () => {
    const scheduler = new WeatherScheduler(3);
    const lengths: number[] = [];
    let on = 0;
    for (let t = 0; t < 20 * 24 * 3600; t += 5) {
      scheduler.tick(5, ctx({ day: Math.floor(t / 86400) }));
      if (scheduler.active) on += 5;
      else if (on > 0) {
        lengths.push(on);
        on = 0;
      }
    }
    expect(lengths.length).toBeGreaterThan(10);
    expect(Math.min(...lengths)).toBeGreaterThanOrEqual(WEATHER_TIMING.duration[0] - 5);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(WEATHER_TIMING.duration[1] + 5);
  });

  it('is reproducible for a seed', () => {
    const a = simulate(new WeatherScheduler(9), 7 * 24 * 3600, () => ctx(), 5).started;
    const b = simulate(new WeatherScheduler(9), 7 * 24 * 3600, () => ctx(), 5).started;
    const c = simulate(new WeatherScheduler(10), 7 * 24 * 3600, () => ctx(), 5).started;
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });
});

describe('calm, hidden and reduced-motion gating', () => {
  it('starts nothing while not allowed, and its clocks stand still', () => {
    const a = new WeatherScheduler(13);
    const b = new WeatherScheduler(13);
    const held = simulate(a, 5 * 3600, () => ctx({ allowed: false }));
    expect(held.started).toEqual([]);
    expect(a.active).toBe(false);
    // afterwards it behaves like one that was never held (no catching up)
    expect(simulate(a, 4 * 3600).started).toEqual(simulate(b, 4 * 3600).started);
  });

  it('fades a weather day out and drops it when the gate closes', () => {
    const scheduler = new WeatherScheduler(1);
    expect(scheduler.force('rain', 300)).toBe(true);
    for (let i = 0; i < 40; i++) scheduler.tick(1, ctx());
    expect(scheduler.amount).toBe(1);
    scheduler.tick(WEATHER_SUSPEND_FADE / 2, ctx({ allowed: false }));
    expect(scheduler.active).toBe(true);
    expect(scheduler.amount).toBeLessThan(1);
    scheduler.tick(WEATHER_SUSPEND_FADE, ctx({ allowed: false }));
    expect(scheduler.active).toBe(false);
    expect(scheduler.amount).toBe(0);
  });

  it('resumes where it was when allowed again soon', () => {
    const scheduler = new WeatherScheduler(1);
    scheduler.force('snow', 300);
    scheduler.tick(50, ctx());
    scheduler.tick(0.5, ctx({ allowed: false }));
    scheduler.tick(1, ctx());
    expect(scheduler.t).toBeCloseTo(51);
    expect(scheduler.suspended).toBe(0);
  });

  it('clear() forgets the weather (reduced motion, graphics turned down)', () => {
    const scheduler = new WeatherScheduler(1);
    scheduler.force('rain', 300);
    scheduler.clear();
    expect(scheduler.active).toBe(false);
    expect(scheduler.amount).toBe(0);
  });

  it('waits for a dry scene (a kite, a balloon) to finish before it starts', () => {
    const scheduler = new WeatherScheduler(4);
    const first = WEATHER_TIMING.first[1] + 5;
    // dry scene on for a long while: nothing starts, however late
    let started = false;
    for (let t = 0; t < first + 600; t++)
      if (scheduler.tick(1, ctx({ dryBusy: true }))) started = true;
    expect(started).toBe(false);
    // as soon as it is gone the weather starts (within the retry interval)
    let after = 0;
    while (!scheduler.tick(1, ctx()) && after < 20) after++;
    expect(scheduler.active).toBe(true);
    expect(after).toBeLessThanOrEqual(7);
  });

  it('does not force a second weather day over the one that is on', () => {
    const scheduler = new WeatherScheduler(1);
    expect(scheduler.force('rain', 100)).toBe(true);
    expect(scheduler.force('snow', 100)).toBe(false);
    expect(scheduler.kind).toBe('rain');
  });
});

describe('seasons are the ones the backdrop knows', () => {
  it('has a choice for every season', () => {
    for (const season of SEASONS as readonly Season[])
      expect(weatherChoices(season).length).toBeGreaterThan(0);
  });
});
