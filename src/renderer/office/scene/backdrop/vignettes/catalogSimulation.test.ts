import { describe, expect, it } from 'vitest';
import type { TimeOfDayName } from '../../../../shared/theme/sceneTokens';
import { SEASONS, type Season } from '../motion';
import { WEATHER_PER_DAY, WeatherScheduler } from '../weather';
import { CATALOG } from './catalog';
import { MAX_ACTIVE, VignetteScheduler } from './scheduler';

const DAY_SECONDS = 24 * 3600;
const presetAt = (hour: number): TimeOfDayName =>
  hour < 6 || hour >= 19 ? 'night' : hour < 9 ? 'morning' : hour < 16 ? 'day' : 'golden';

interface Result {
  starts: Map<string, number>;
  /** Seconds with nothing playing, with something playing, and with weather */
  idle: number;
  busy: number;
  /** Seconds the gate was open */
  allowed: number;
  wet: number;
  maxBig: number;
  maxActive: number;
  dryDuringWeather: number;
  eventStarts: number;
  weatherPerDay: Map<number, number>;
}

function simulate(days: number, seed: number): Result {
  const scheduler = new VignetteScheduler(CATALOG, seed);
  const weather = new WeatherScheduler(seed);
  const r: Result = {
    starts: new Map(),
    idle: 0,
    busy: 0,
    allowed: 0,
    wet: 0,
    maxBig: 0,
    maxActive: 0,
    dryDuringWeather: 0,
    eventStarts: 0,
    weatherPerDay: new Map(),
  };
  const dt = 2;
  for (let t = 0; t < days * DAY_SECONDS; t += dt) {
    const day = Math.floor(t / DAY_SECONDS);
    const hour = (t % DAY_SECONDS) / 3600;
    const season: Season = SEASONS[Math.floor(day / 5) % 4]!;
    // the office is looked at from 08:00 to midnight; the rest of the day it is calm or closed (the
    // gate is shut)
    const open = hour >= 8;
    const started = weather.tick(dt, {
      allowed: open,
      season,
      day,
      dryBusy: scheduler.active.some((a) => a.def.dry === true),
    });
    if (started) r.weatherPerDay.set(day, (r.weatherPerDay.get(day) ?? 0) + 1);
    for (const run of scheduler.tick(dt, {
      allowed: open,
      preset: presetAt(hour),
      season,
      day,
      weather: weather.active,
    })) {
      r.starts.set(run.def.id, (r.starts.get(run.def.id) ?? 0) + 1);
      if (run.def.event) r.eventStarts++;
    }
    if (!open) {
      scheduler.dropFaded();
      continue;
    }
    r.allowed += dt;
    if (scheduler.active.length === 0) r.idle += dt;
    else r.busy += dt;
    if (weather.active) {
      r.wet += dt;
      if (scheduler.active.some((a) => a.def.dry)) r.dryDuringWeather++;
    }
    r.maxBig = Math.max(r.maxBig, scheduler.active.filter((a) => a.def.big).length);
    r.maxActive = Math.max(r.maxActive, scheduler.active.length);
  }
  return r;
}

describe('the real catalog and the weather, played together', () => {
  const run = simulate(40, 31);

  it('never has two big scenes, or more than two scenes, at once', () => {
    expect(run.maxBig).toBeLessThanOrEqual(1);
    expect(run.maxActive).toBeLessThanOrEqual(MAX_ACTIVE);
  });

  it('never has a dry scene (a kite, a balloon, the fireworks) playing in the rain or the snow', () => {
    expect(run.dryDuringWeather).toBe(0);
    expect(run.wet).toBeGreaterThan(0);
  });

  it('never starts a celebration by itself', () => {
    expect(run.eventStarts).toBe(0);
    expect(run.starts.has('fireworks-celebration')).toBe(false);
    expect(run.starts.has('confetti-sky')).toBe(false);
  });

  it('plays every common and uncommon scene (the new ones too) over a few weeks and seasons', () => {
    const scheduled = CATALOG.filter((d) => !d.event && d.rarity !== 'rare');
    const missing = scheduled.filter((d) => !run.starts.has(d.id)).map((d) => d.id);
    expect(missing).toEqual([]);
  });

  it('has no more than the weather limit a day and is dry nearly all the time', () => {
    for (const n of run.weatherPerDay.values()) expect(n).toBeLessThanOrEqual(WEATHER_PER_DAY);
    expect(run.wet / run.allowed).toBeLessThan(0.12);
  });

  it('keeps the rare scenes rare: the balloon trio a handful of times a month, not a daily thing', () => {
    expect(run.starts.get('balloon-trio') ?? 0).toBeGreaterThan(0);
    expect(run.starts.get('balloon-trio') ?? 0).toBeLessThan(40 * 3);
    const commons = [...run.starts].filter(
      ([id]) => CATALOG.find((d) => d.id === id)?.rarity === 'common',
    );
    const rares = [...run.starts].filter(
      ([id]) => CATALOG.find((d) => d.id === id)?.rarity === 'rare',
    );
    const total = (list: [string, number][]) => list.reduce((n, [, c]) => n + c, 0);
    expect(total(rares) * 10).toBeLessThan(total(commons));
  });
});
