import { describe, expect, it } from 'vitest';
import { auroraAlphas, layoutSnow, ribbonUniforms, snowPosition, type SnowOut } from './aurora';
import {
  AURORA_NIGHT,
  BACKDROP_THEME_IDS,
  CLOUD_TERRACE,
  MAX_AURORA_RIBBONS,
  MAX_SNOW,
  PRESETS,
  STAGES,
  backdropThemeOf,
  validateTheme,
} from './theme';
import { AURORA_CATALOG, CATALOG, catalogFor, validateVignette } from './vignettes/catalog';

describe('the Aurora Night backdrop theme', () => {
  it('is a valid theme', () => {
    expect(validateTheme(AURORA_NIGHT)).toEqual([]);
    expect(AURORA_NIGHT.id).toBe('aurora-night');
  });

  it('is registered next to the default and never the default', () => {
    expect([...BACKDROP_THEME_IDS]).toEqual(['cloud-terrace', 'aurora-night']);
    expect(backdropThemeOf('aurora-night')).toBe(AURORA_NIGHT);
    expect(backdropThemeOf('cloud-terrace')).toBe(CLOUD_TERRACE);
    expect(CLOUD_TERRACE.aurora).toBeUndefined();
  });

  it('is a night sky at every hour: a dark top, stars and a moon in all four presets (the clock only warms the horizon and the aurora)', () => {
    for (const preset of PRESETS) {
      const p = AURORA_NIGHT.palettes[preset];
      const [top] = p.sky;
      const lum = (hex: string): number => {
        const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
        return 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
      };
      expect(lum(top), `${preset} sky top`).toBeLessThan(0.14);
      expect(p.starAlpha, preset).toBeGreaterThan(0.5);
      expect(p.moonAlpha, preset).toBeGreaterThan(0.8);
      expect(p.hillsAlpha, preset).toBe(1);
      expect(p.night, preset).toBe(1);
      expect(p.auroraAlpha, preset).toBeGreaterThan(0.4);
      expect(p.snowAlpha, preset).toBeGreaterThan(0.4);
    }
    // the full aurora by day and by night; a fainter one at the edges of the day
    expect(AURORA_NIGHT.palettes.day.auroraAlpha).toBe(1);
    expect(AURORA_NIGHT.palettes.night.auroraAlpha).toBe(1);
    expect(AURORA_NIGHT.palettes.golden.auroraAlpha!).toBeLessThan(1);
    expect(AURORA_NIGHT.palettes.morning.auroraAlpha!).toBeLessThan(1);
  });

  it('has its own ribbons (at most three, additive, with distinct heights) and snow (a bounded batch)', () => {
    const aurora = AURORA_NIGHT.aurora!;
    expect(aurora.ribbons.length).toBeGreaterThanOrEqual(2);
    expect(aurora.ribbons.length).toBeLessThanOrEqual(MAX_AURORA_RIBBONS);
    expect(new Set(aurora.ribbons.map((r) => r.base)).size).toBe(aurora.ribbons.length);
    expect(aurora.snow.count).toBeGreaterThan(20);
    expect(aurora.snow.count).toBeLessThanOrEqual(MAX_SNOW);
    for (const r of aurora.ribbons) {
      const u = ribbonUniforms(r);
      expect(u.band).toEqual([r.base, r.reach, r.speed, r.gain]);
      expect(u.shape[0]).toBe(r.waves);
    }
  });

  it('is night for the vignettes too, has no rain days and no daytime layer', () => {
    expect(AURORA_NIGHT.vignettes.preset).toBe('night');
    expect(AURORA_NIGHT.vignettes.weather).toBe(false);
    expect(AURORA_NIGHT.dayAmbient).toBeUndefined();
    expect(CLOUD_TERRACE.vignettes.preset).toBeUndefined();
    for (const stage of STAGES) expect(AURORA_NIGHT.lanes[stage]).toBeDefined();
  });

  it('the validator rejects a broken aurora', () => {
    const bad = {
      ...AURORA_NIGHT,
      aurora: {
        ...AURORA_NIGHT.aurora!,
        ribbons: [{ ...AURORA_NIGHT.aurora!.ribbons[0]!, low: 'green', gain: 4 }],
        snow: { ...AURORA_NIGHT.aurora!.snow, count: 5000 },
      },
    };
    const problems = validateTheme(bad);
    expect(problems.some((p) => p.includes('low'))).toBe(true);
    expect(problems.some((p) => p.includes('gain'))).toBe(true);
    expect(problems.some((p) => p.includes('snow.count'))).toBe(true);
  });
});

describe('the shooting stars of Aurora Night', () => {
  it('belong to Aurora Night alone: not in the shared catalog, so the default backdrop never plays them', () => {
    expect(AURORA_CATALOG.length).toBeGreaterThanOrEqual(3);
    const shared = new Set(CATALOG.map((d) => d.id));
    for (const d of AURORA_CATALOG) expect(shared.has(d.id), d.id).toBe(false);
    expect(catalogFor('cloud-terrace')).toBe(CATALOG);
    expect(catalogFor('aurora-night')).toHaveLength(CATALOG.length + AURORA_CATALOG.length);
    for (const d of AURORA_CATALOG)
      expect(catalogFor('cloud-terrace').some((x) => x.id === d.id)).toBe(false);
  });

  it('are valid vignettes in the sky stage at night, so the zone and reservation system keeps them off everything else', () => {
    const ids = new Set<string>();
    for (const d of AURORA_CATALOG) {
      expect(validateVignette(d, ids), d.id).toEqual([]);
      ids.add(d.id);
      expect(d.stage).toBe('sky');
      expect(d.presets).toEqual(['night']);
      expect(d.actors).toEqual([]);
      expect(d.duration).toBeLessThan(10);
    }
  });

  it('are rare: uncommon at the commonest and one pair that is rare', () => {
    expect(AURORA_CATALOG.some((d) => d.rarity === 'rare')).toBe(true);
    expect(AURORA_CATALOG.every((d) => d.rarity !== 'common')).toBe(true);
  });
});

describe('the snow', () => {
  const cfg = AURORA_NIGHT.aurora!.snow;
  const out = (): SnowOut => ({ x: 0, y: 0, size: 0, parallax: 0, alpha: 0 });

  it('lays out the same flakes every time (seeded), as many as the theme asks for', () => {
    const a = layoutSnow(cfg);
    const b = layoutSnow(cfg);
    expect(a).toEqual(b);
    expect(a).toHaveLength(cfg.count);
    for (const s of a) {
      expect(s.depth).toBeGreaterThanOrEqual(0);
      expect(s.depth).toBeLessThanOrEqual(1);
    }
  });

  it('keeps every flake on the screen (or waiting just off it) at any moment', () => {
    const seeds = layoutSnow(cfg);
    const o = out();
    const W = 1600;
    const H = 900;
    const pad = 80;
    for (const t of [0, 1.7, 33, 600, 12345.6]) {
      for (const s of seeds) {
        snowPosition(s, t, W, H, pad, cfg, o);
        expect(o.y).toBeGreaterThanOrEqual(-pad - 1);
        expect(o.y).toBeLessThanOrEqual(H + pad + 1);
        expect(o.x).toBeGreaterThan(-pad - cfg.sway[1] - 1);
        expect(o.x).toBeLessThan(W + pad + cfg.sway[1] + 1);
      }
    }
  });

  it('falls: a flake is lower a moment later (until it wraps), and the bigger ones fall faster and sit nearer', () => {
    const seeds = layoutSnow(cfg);
    const small = seeds.reduce((a, b) => (a.depth < b.depth ? a : b));
    const big = seeds.reduce((a, b) => (a.depth > b.depth ? a : b));
    const a = out();
    const b = out();
    snowPosition(small, 0, 1600, 900, 80, cfg, a);
    snowPosition(small, 0.5, 1600, 900, 80, cfg, b);
    expect(b.y).toBeGreaterThan(a.y - 0.001);
    const bigA = out();
    const bigB = out();
    snowPosition(big, 0, 1600, 900, 80, cfg, bigA);
    snowPosition(big, 0.5, 1600, 900, 80, cfg, bigB);
    const dy = (x: SnowOut, y: SnowOut): number => (y.y - x.y + 1060) % 1060;
    expect(dy(bigA, bigB)).toBeGreaterThan(dy(a, b));
    expect(bigA.size).toBeGreaterThan(a.size);
    expect(bigA.parallax).toBeGreaterThan(a.parallax);
    expect(bigA.alpha).toBeGreaterThan(a.alpha);
  });

  it('is a function of the clock alone: the same moment gives the same picture', () => {
    const [s] = layoutSnow(cfg);
    const a = out();
    const b = out();
    snowPosition(s!, 123.4, 1600, 900, 80, cfg, a);
    snowPosition(s!, 123.4, 1600, 900, 80, cfg, b);
    expect(a).toEqual(b);
  });
});

describe('reduced motion', () => {
  it('keeps the ribbons (standing still) and drops the snow', () => {
    expect(auroraAlphas({ auroraAlpha: 1, snowAlpha: 1 }, true)).toEqual({ aurora: 1, snow: 0 });
    expect(auroraAlphas({ auroraAlpha: 1, snowAlpha: 1 }, false)).toEqual({ aurora: 1, snow: 1 });
    expect(auroraAlphas({}, false)).toEqual({ aurora: 0, snow: 0 });
  });
});
