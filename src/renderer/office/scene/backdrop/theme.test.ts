import { describe, expect, it } from 'vitest';
import { LIGHTING_PRESETS } from '../../../shared/theme/sceneTokens';
import {
  CLOUD_TERRACE,
  DAY_AMBIENT_MAX,
  PRESETS,
  PaletteFade,
  STAGES,
  ambientBudget,
  evalExpr,
  laneWorld,
  mixPalette,
  validateTheme,
} from './theme';

describe('the Cloud Terrace theme', () => {
  it('is valid', () => {
    expect(validateTheme(CLOUD_TERRACE)).toEqual([]);
  });

  it('paints a sky by day: a real gradient, the sun, the ridges in the haze; no moon, stars or fireflies', () => {
    for (const preset of ['morning', 'day', 'golden'] as const) {
      const p = CLOUD_TERRACE.palettes[preset];
      const plain = LIGHTING_PRESETS[preset].background.toLowerCase();
      // no longer the flat preset colour: three different stops, top to horizon
      expect(new Set(p.sky.map((c) => c.toLowerCase())).size, preset).toBe(3);
      expect(p.sky[0].toLowerCase(), preset).not.toBe(plain);
      expect(p.hillsAlpha, preset).toBe(1);
      expect(p.sunAlpha, preset).toBeGreaterThan(0.4);
      expect(p.hillsMist, preset).toBeGreaterThan(0);
      expect(p.hazeAlpha, preset).toBeGreaterThan(0);
      expect(p.moonAlpha).toBe(0);
      expect(p.starAlpha).toBe(0);
      expect(p.moteAlpha).toBe(0);
      expect(p.night).toBe(0);
    }
  });

  it('makes golden hour the showpiece: the strongest light shafts, rim light and glow', () => {
    const { morning, day, golden } = CLOUD_TERRACE.palettes;
    for (const other of [morning, day]) {
      expect(golden.rays!).toBeGreaterThan(other.rays!);
      expect(golden.rimAlpha!).toBeGreaterThan(other.rimAlpha!);
      expect(golden.sunAlpha!).toBeGreaterThanOrEqual(other.sunAlpha!);
    }
    expect(golden.sunY!).toBeGreaterThan(day.sunY!);
    expect(golden.sunX!).toBeLessThan(0.35);
  });

  it('keeps the night sky as it was: none of the day layers show', () => {
    const night = CLOUD_TERRACE.palettes.night;
    for (const key of [
      'sunAlpha',
      'rays',
      'hazeAlpha',
      'hillsMist',
      'rimAlpha',
      'mottle',
      'trailAlpha',
    ] as const)
      expect(night[key], key).toBe(0);
    // the far mountain range is a day layer (it would merge with the night hills)
    expect(CLOUD_TERRACE.hills.find((h) => h.id === 'mountains')?.dayOnly).toBe(true);
  });

  it('turns into the illustrated sky at night', () => {
    const night = CLOUD_TERRACE.palettes.night;
    expect(night.hillsAlpha).toBe(1);
    expect(night.moonAlpha).toBe(1);
    expect(night.starAlpha).toBeGreaterThan(0.5);
    expect(night.windowAlpha).toBeGreaterThan(0.5);
    expect(night.moteAlpha).toBeGreaterThan(0.5);
    expect(night.night).toBe(1);
    expect(night.sky[0]).toBe('#1F2547');
  });

  it('has a lane for every stage', () => {
    for (const stage of STAGES) expect(CLOUD_TERRACE.lanes[stage], stage).toBeDefined();
  });

  describe('the daytime ambient layer', () => {
    const ambientKeys = ['cloud', 'cloudAlpha', 'driftAlpha', 'bird', 'birdAlpha'] as const;

    it('has its numbers in the theme and a palette entry for every time of day', () => {
      expect(CLOUD_TERRACE.dayAmbient).toBeDefined();
      for (const preset of PRESETS) {
        for (const key of ambientKeys) {
          expect(CLOUD_TERRACE.palettes[preset][key], `${preset}.${key}`).toBeDefined();
        }
      }
    });

    it('is quiet by day and gone at night', () => {
      for (const preset of ['morning', 'day', 'golden'] as const) {
        const p = CLOUD_TERRACE.palettes[preset];
        expect(p.cloudAlpha).toBeGreaterThan(0);
        // soft: even the nearest, most opaque cloud stays well short of solid
        expect(p.cloudAlpha! * CLOUD_TERRACE.dayAmbient!.clouds.near.alpha).toBeLessThan(0.8);
        expect(p.driftAlpha).toBeGreaterThan(0);
        expect(p.birdAlpha).toBeGreaterThan(0);
      }
      const night = CLOUD_TERRACE.palettes.night;
      expect(night.cloudAlpha).toBe(0);
      expect(night.driftAlpha).toBe(0);
      expect(night.birdAlpha).toBe(0);
    });

    it('fades out with the cross-fade into night (and in again at dawn)', () => {
      const fade = new PaletteFade(CLOUD_TERRACE.palettes);
      fade.setPeriod('day');
      const day = fade.current.cloudAlpha!;
      fade.setPeriod('night');
      fade.step(1);
      const early = fade.current.cloudAlpha!;
      fade.step(1);
      const mid = fade.current.cloudAlpha!;
      fade.step(3);
      expect(day).toBeGreaterThan(early);
      expect(early).toBeGreaterThan(mid);
      expect(mid).toBeGreaterThan(0);
      expect(fade.current.cloudAlpha).toBe(0);
      expect(fade.current.driftAlpha).toBe(0);
      expect(fade.current.birdAlpha).toBe(0);
      fade.setPeriod('morning');
      fade.step(10);
      expect(fade.current.cloudAlpha).toBe(CLOUD_TERRACE.palettes.morning.cloudAlpha);
    });

    it('can be dropped or changed by a theme', () => {
      const none = structuredClone(CLOUD_TERRACE);
      delete none.dayAmbient;
      for (const preset of PRESETS)
        for (const key of ambientKeys) delete none.palettes[preset][key];
      expect(validateTheme(none)).toEqual([]);
    });

    it('rejects too many sprites, a missing season and a bad colour', () => {
      const crowded = structuredClone(CLOUD_TERRACE);
      crowded.dayAmbient!.drift.count = 16;
      crowded.dayAmbient!.clouds.count = 10;
      expect(ambientBudget(crowded.dayAmbient)).toBeGreaterThan(DAY_AMBIENT_MAX);
      expect(validateTheme(crowded).some((p) => p.includes('sprites at once'))).toBe(true);

      const broken = structuredClone(CLOUD_TERRACE);
      delete (broken.dayAmbient!.drift.seasons as unknown as Record<string, unknown>).winter;
      broken.dayAmbient!.drift.seasons.autumn.tints = ['orange'];
      broken.dayAmbient!.birds.flock = [3, 9];
      const problems = validateTheme(broken);
      expect(problems.some((p) => p.includes('seasons.winter is missing'))).toBe(true);
      expect(problems.some((p) => p.includes('seasons.autumn.tints[0]'))).toBe(true);
      expect(problems.some((p) => p.includes('birds.flock[1]'))).toBe(true);
    });
  });

  it('rejects a theme with a missing palette key or a bad colour', () => {
    const broken = structuredClone(CLOUD_TERRACE);
    delete (broken.palettes.night as unknown as Record<string, unknown>).moon;
    broken.palettes.night.plinthTop = 'red';
    const problems = validateTheme(broken);
    expect(problems.some((p) => p.includes('palettes.night.moon is missing'))).toBe(true);
    expect(problems.some((p) => p.includes('palettes.night.plinthTop'))).toBe(true);
  });
});

describe('palette cross-fade', () => {
  const day = CLOUD_TERRACE.palettes.day;
  const night = CLOUD_TERRACE.palettes.night;

  it('mixes colours and numbers', () => {
    const half = mixPalette(day, night, 0.5);
    expect(half.sunAlpha).toBeCloseTo(day.sunAlpha! / 2);
    expect(half.night).toBeCloseTo(0.5);
    expect(mixPalette(day, night, 1).night).toBe(1);
    expect(mixPalette(day, night, 1).sky).toEqual(night.sky.map((c) => c.toUpperCase()));
  });

  it('snaps on the first call, then fades over 4 seconds, eased', () => {
    const fade = new PaletteFade(CLOUD_TERRACE.palettes);
    fade.setPeriod('day');
    expect(fade.current.night).toBe(0);
    expect(fade.fading).toBe(false);
    fade.setPeriod('night');
    expect(fade.fading).toBe(true);
    fade.step(1);
    expect(fade.current.night).toBeGreaterThan(0);
    expect(fade.current.night).toBeLessThan(0.5);
    fade.step(1);
    expect(fade.current.night).toBeCloseTo(0.5, 1);
    fade.step(2.5);
    expect(fade.fading).toBe(false);
    expect(fade.current.night).toBe(1);
  });

  it('can switch instantly (reduced motion)', () => {
    const fade = new PaletteFade(CLOUD_TERRACE.palettes);
    fade.setPeriod('day');
    fade.setPeriod('night', true);
    expect(fade.fading).toBe(false);
    expect(fade.current.night).toBe(1);
    expect(fade.setPeriod('night')).toBe(false);
  });

  it('has all four presets', () => {
    expect(PRESETS.every((p) => CLOUD_TERRACE.palettes[p])).toBe(true);
  });
});

describe('lanes', () => {
  it('evaluates expressions in the floor size', () => {
    expect(evalExpr('W+9', 12, 10)).toBe(21);
    expect(evalExpr('-9', 12, 10)).toBe(-9);
    expect(evalExpr('D*0.5-3', 12, 10)).toBe(2);
    expect(evalExpr('W + 1.5', 8, 6)).toBe(9.5);
  });

  it('places a lane relative to the room', () => {
    const lane = laneWorld(CLOUD_TERRACE.lanes.road, 12, 10);
    expect(lane.az).toBeGreaterThan(10); // in front of the floor's near edge
    expect(lane.dx).toBeCloseTo(1);
    expect(lane.length).toBeGreaterThan(12);
    const bigger = laneWorld(CLOUD_TERRACE.lanes.road, 12, 14);
    expect(bigger.az).toBeCloseTo(lane.az + 4);
  });
});
