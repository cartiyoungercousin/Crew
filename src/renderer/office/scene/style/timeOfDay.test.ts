import { describe, expect, it } from 'vitest';
import { LIGHTING_PRESETS } from '../../../shared/theme/sceneTokens';
import { CLOUD_TERRACE, PaletteFade } from '../backdrop/theme';
import {
  CROSSFADE_SECONDS,
  LightingFade,
  blendAt,
  hourOf,
  lightingFor,
  mixHex,
  mixPresets,
  periodFor,
} from './timeOfDay';

describe('periodFor', () => {
  it('follows the table: morning 6-10, day 10-16, golden 16-19, night 19-6', () => {
    expect(periodFor(6)).toBe('morning');
    expect(periodFor(9.99)).toBe('morning');
    expect(periodFor(10)).toBe('day');
    expect(periodFor(15.5)).toBe('day');
    expect(periodFor(16)).toBe('golden');
    expect(periodFor(18.99)).toBe('golden');
    expect(periodFor(19)).toBe('night');
    expect(periodFor(23.9)).toBe('night');
    expect(periodFor(0)).toBe('night');
    expect(periodFor(5.99)).toBe('night');
  });
  it('wraps hours and survives garbage', () => {
    expect(periodFor(24 + 12)).toBe('day');
    expect(periodFor(-1)).toBe('night');
    expect(periodFor(Number.NaN)).toBe('day');
    expect(periodFor(Infinity)).toBe('day');
  });
});

describe('lightingFor', () => {
  it('returns the preset from the art direction table', () => {
    expect(lightingFor(12).preset).toBe(LIGHTING_PRESETS.day);
    expect(lightingFor(12).preset.keyColor).toBe('#FFF3DC');
    expect(lightingFor(17).preset.keyColor).toBe('#FFC487');
    expect(lightingFor(8).preset.keyIntensity).toBe(1.5);
  });
  it('turns the desk lamps on at golden hour (0.6) and night (1.0) only', () => {
    expect(lightingFor(8).preset.lamps).toBe(0);
    expect(lightingFor(12).preset.lamps).toBe(0);
    expect(lightingFor(17).preset.lamps).toBe(0.6);
    expect(lightingFor(22).preset.lamps).toBe(1);
  });
  it('has no floor light patch at night', () => {
    expect(lightingFor(2).preset.floorPatch).toBe(0);
  });
});

describe('hourOf', () => {
  it('includes minutes', () => {
    expect(hourOf(new Date(2026, 0, 1, 16, 30))).toBeCloseTo(16.5);
  });
});

describe('mixHex / mixPresets', () => {
  it('mixes colours', () => {
    expect(mixHex('#000000', '#ffffff', 0)).toBe('#000000');
    expect(mixHex('#000000', '#ffffff', 1)).toBe('#FFFFFF');
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
  });
  it('mixes whole presets and clamps k', () => {
    const a = LIGHTING_PRESETS.day;
    const b = LIGHTING_PRESETS.night;
    expect(mixPresets(a, b, 0).keyIntensity).toBe(a.keyIntensity);
    expect(mixPresets(a, b, 1).keyIntensity).toBe(b.keyIntensity);
    expect(mixPresets(a, b, 2).keyIntensity).toBe(b.keyIntensity);
    expect(mixPresets(a, b, 0.5).keyIntensity).toBeCloseTo((a.keyIntensity + b.keyIntensity) / 2);
    expect(mixPresets(a, b, 0.5).lamps).toBeCloseTo(0.5);
  });
});

describe('LightingFade', () => {
  it('applies the first preset at once, then cross-fades over 4 seconds', () => {
    const fade = new LightingFade();
    expect(fade.setTarget(lightingFor(12))).toBe(true);
    expect(fade.current).toBe(LIGHTING_PRESETS.day);
    expect(fade.fading).toBe(false);

    expect(fade.setTarget(lightingFor(20))).toBe(true);
    expect(fade.fading).toBe(true);
    fade.step(CROSSFADE_SECONDS / 2);
    // Halfway in time is halfway in value for a smoothstep.
    expect(fade.current.keyIntensity).toBeCloseTo(
      (LIGHTING_PRESETS.day.keyIntensity + LIGHTING_PRESETS.night.keyIntensity) / 2,
      1,
    );
    fade.step(CROSSFADE_SECONDS);
    expect(fade.fading).toBe(false);
    expect(fade.current.keyColor).toBe(LIGHTING_PRESETS.night.keyColor);
  });
  it('ignores the same period again and can snap', () => {
    const fade = new LightingFade();
    fade.setTarget(lightingFor(12));
    expect(fade.setTarget(lightingFor(13))).toBe(false);
    fade.setTarget(lightingFor(20), true);
    expect(fade.fading).toBe(false);
    expect(fade.current).toBe(LIGHTING_PRESETS.night);
  });
  it('restarts from where it is when the target changes mid-fade', () => {
    const fade = new LightingFade();
    fade.setTarget(lightingFor(12));
    fade.setTarget(lightingFor(20));
    fade.step(2);
    const mid = fade.current.keyIntensity;
    fade.setTarget(lightingFor(17));
    fade.step(0.001);
    expect(Math.abs(fade.current.keyIntensity - mid)).toBeLessThan(0.05);
  });
});

describe('following the scene clock (setBlend)', () => {
  it('snaps first, then follows small steps without a fade (so a drifting clock never keeps the office busy)', () => {
    const fade = new LightingFade();
    expect(fade.setBlend(blendAt(18.5), 'follow')).toBe(true);
    expect(fade.fading).toBe(false);
    const a = fade.current.keyIntensity;
    expect(fade.setBlend(blendAt(18.6), 'follow')).toBe(true);
    expect(fade.fading).toBe(false);
    expect(fade.current.keyIntensity).not.toBe(a);
    // the same moment again changes nothing
    expect(fade.setBlend(blendAt(18.6), 'follow')).toBe(false);
    // a pure stretch of day is one key: a minute later is not a change
    fade.setBlend(blendAt(12), 'snap');
    expect(fade.setBlend(blendAt(12.02), 'follow')).toBe(false);
  });

  it('cross-fades a deliberate jump, and a follow during it moves the target along', () => {
    const fade = new LightingFade();
    fade.setBlend(blendAt(13), 'snap');
    fade.setBlend(blendAt(22), 'fade');
    expect(fade.fading).toBe(true);
    fade.step(CROSSFADE_SECONDS / 2);
    fade.setBlend(blendAt(17.5), 'follow');
    expect(fade.fading).toBe(true);
    fade.step(CROSSFADE_SECONDS);
    expect(fade.current).toBe(LIGHTING_PRESETS.golden);
  });

  it('keeps the backdrop palette in step', () => {
    const pal = new PaletteFade(CLOUD_TERRACE.palettes);
    pal.setBlend(blendAt(19), 'follow');
    expect(pal.current.night).toBeGreaterThan(0.3);
    expect(pal.current.night).toBeLessThan(0.7);
    expect(pal.fading).toBe(false);
    pal.setBlend(blendAt(13), 'fade');
    expect(pal.fading).toBe(true);
    pal.step(CROSSFADE_SECONDS);
    expect(pal.current).toBe(CLOUD_TERRACE.palettes.day);
    expect(pal.period).toBe('day');
  });
});
