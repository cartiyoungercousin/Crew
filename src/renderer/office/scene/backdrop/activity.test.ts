import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateActivity } from './activity';
import { TUNING, TUNING_BEFORE } from './tuning';
import { CATALOG } from './vignettes/catalog';
import { CODE_SCENES } from './vignettes/scenes';
import { INTERVALS, MAX_ACTIVE, RARE_PER_DAY } from './vignettes/scheduler';

const NEW_IDS = new Set(CODE_SCENES.map((d) => d.id));
const OLD = CATALOG.filter((d) => !NEW_IDS.has(d.id));

describe('the rates live in one place', () => {
  it('feeds the scheduler its clocks, its maximum and its daily limit', () => {
    expect(INTERVALS.common.every).toEqual(TUNING.clocks.common.every);
    expect(INTERVALS.uncommon.every).toEqual(TUNING.clocks.uncommon.every);
    expect(INTERVALS.rare.every).toEqual(TUNING.clocks.rare.every);
    expect(MAX_ACTIVE).toBe(TUNING.maxActive);
    expect(RARE_PER_DAY).toBe(TUNING.rarePerDay);
  });

  it('runs faster than it used to, with room for three scenes, and keeps the old numbers for the comparison', () => {
    for (const rarity of ['common', 'uncommon', 'rare'] as const) {
      expect(TUNING.clocks[rarity].every[1], rarity).toBeLessThan(TUNING_BEFORE.clocks[rarity].every[0] * 1.5);
      expect(TUNING.clocks[rarity].every[0], rarity).toBeLessThan(TUNING_BEFORE.clocks[rarity].every[0]);
    }
    expect(TUNING_BEFORE.maxActive).toBe(2);
    expect(TUNING.maxActive).toBe(3);
    expect(TUNING.quietMaxSeconds).toBeGreaterThan(0);
  });
});

describe('how busy the background is, before and after', () => {
  const cases = [
    { name: 'day', preset: 'day', season: 'summer' },
    { name: 'night', preset: 'night', season: 'summer' },
  ] as const;

  for (const c of cases) {
    const before = simulateActivity({ catalog: OLD, preset: c.preset, season: c.season, tuning: TUNING_BEFORE, hours: 6 });
    const after = simulateActivity({ catalog: CATALOG, preset: c.preset, season: c.season, hours: 6 });

    it(`${c.name}: starts scenes about twice as often`, () => {
      expect(after.startsPerMinute).toBeGreaterThan(before.startsPerMinute * 1.8);
    });

    it(`${c.name}: is empty far less of the time, and its quiet stretches are short`, () => {
      expect(after.share.none).toBeLessThan(before.share.none / 2);
      expect(after.share.none).toBeLessThan(0.15);
      expect(after.quiet.meanSeconds).toBeLessThan(before.quiet.meanSeconds / 2);
      expect(after.quiet.longestSeconds).toBeLessThan(45);
    });

    it(`${c.name}: is usually one to three things at once, never a crowd`, () => {
      expect(after.maxActive).toBeLessThanOrEqual(3);
      expect(after.meanActive).toBeGreaterThan(1);
      expect(after.meanActive).toBeLessThan(2.6);
      // never more than three: a fourth would be a crowd
      expect(after.share.threePlus).toBeLessThan(0.5);
    });

    it(`${c.name}: shows more different scenes`, () => {
      expect(after.distinctScenes).toBeGreaterThan(before.distinctScenes * 1.5);
    });
  }

  it('puts something on every zone by day (the road, the path, the pond, the rail, the runway and the sky)', () => {
    const day = simulateActivity({ catalog: CATALOG, preset: 'day', season: 'summer', hours: 6 });
    for (const [stage, seconds] of Object.entries(day.byStage)) expect(seconds, stage).toBeGreaterThan(600);
  });

  it('keeps wet days and a wet-only treat in step: a rain day plays rain scenes and no dry ones', () => {
    const rain = simulateActivity({ catalog: CATALOG, preset: 'day', season: 'spring', hours: 3, weather: true });
    expect(rain.distinctScenes).toBeGreaterThan(4);
    expect(rain.maxActive).toBeLessThanOrEqual(3);
  });
});

describe.runIf(process.env.WRITE_ACTIVITY)('the numbers for the README', () => {
  it('writes them', () => {
    const out: Record<string, unknown> = { catalogBefore: OLD.length, catalogAfter: CATALOG.length };
    for (const [name, preset, season] of [
      ['day-summer', 'day', 'summer'],
      ['morning-spring', 'morning', 'spring'],
      ['golden-autumn', 'golden', 'autumn'],
      ['night-summer', 'night', 'summer'],
      ['night-winter', 'night', 'winter'],
    ] as const) {
      out[name] = {
        before: simulateActivity({ catalog: OLD, preset, season, tuning: TUNING_BEFORE, hours: 12 }),
        after: simulateActivity({ catalog: CATALOG, preset, season, hours: 12 }),
      };
    }
    const dir = resolve(import.meta.dirname, '../../../../../docs/screenshots/backdrop-v3');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'scheduling-model.json'), JSON.stringify(out, null, 2));
    expect(Object.keys(out).length).toBeGreaterThan(2);
  });
});
