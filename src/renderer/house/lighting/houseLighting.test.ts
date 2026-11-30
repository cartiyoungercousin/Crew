import { describe, expect, it } from 'vitest';
import { LIGHTING_PRESETS } from '../../shared/theme/sceneTokens';
import { glowLevel } from '../world/ModuleLibrary';
import { LAMP_DECAY, LAMP_INTENSITY, darkness, lampLevel } from './HouseLighting';

describe('house lighting: the golden hour is not the brightest time of day', () => {
  it('is dark only after the golden hour', () => {
    expect(darkness(LIGHTING_PRESETS.day.lamps)).toBe(0);
    expect(darkness(LIGHTING_PRESETS.golden.lamps)).toBe(0);
    expect(darkness(LIGHTING_PRESETS.night.lamps)).toBe(1);
    expect(darkness(0.8)).toBeCloseTo(0.5);
  });

  it('keeps the lamps a gentle glow at the golden hour and full at night', () => {
    expect(lampLevel(0)).toBe(0);
    expect(lampLevel(LIGHTING_PRESETS.golden.lamps)).toBeCloseTo(0.3);
    expect(lampLevel(1)).toBe(1);
  });

  it('has no hot spot beside a lamp: a linear falloff, so a wall 0.3 m away gets under 7x what 2 m away gets', () => {
    expect(LAMP_DECAY).toBe(1);
    const at = (d: number) => LAMP_INTENSITY / Math.pow(d, LAMP_DECAY);
    expect(at(0.3) / at(2)).toBeLessThan(7);
    // about the light the old rig gave the middle of a room (2.4 / 2^2 at 2 m)
    expect(at(2)).toBeGreaterThan(0.4);
    expect(at(2)).toBeLessThan(0.7);
  });

  it('glows a third at the golden hour and fully at night (lamp heads, lit windows)', () => {
    expect(glowLevel(0)).toBe(0);
    expect(glowLevel(LIGHTING_PRESETS.golden.lamps)).toBeCloseTo(0.36);
    expect(glowLevel(1)).toBe(1);
    expect(glowLevel(2)).toBe(1);
  });
});
