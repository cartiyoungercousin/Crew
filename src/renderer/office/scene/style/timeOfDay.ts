// Time-of-day lighting.

import {
  LIGHTING_PRESETS,
  type AtmospherePreset,
  type LightingPreset,
  type TimeOfDayName,
} from '../../../shared/theme/sceneTokens';

// Seconds the lighting takes to cross-fade when the time of day changes.
export const CROSSFADE_SECONDS = 4;
export const EVALUATE_EVERY_MS = 60_000;

export const PERIOD_STARTS: Readonly<Record<TimeOfDayName, number>> = {
  morning: 6,
  day: 10,
  golden: 16,
  night: 19,
};

export function periodFor(hour: number): TimeOfDayName {
  if (!Number.isFinite(hour)) return 'day';
  const h = ((hour % 24) + 24) % 24;
  if (h >= PERIOD_STARTS.night || h < PERIOD_STARTS.morning) return 'night';
  if (h >= PERIOD_STARTS.golden) return 'golden';
  if (h >= PERIOD_STARTS.day) return 'day';
  return 'morning';
}

export interface Lighting {
  name: TimeOfDayName;
  preset: LightingPreset;
}

// The lighting the real clock calls for at `hour` (0..24, fractions allowed).
export function lightingFor(hour: number): Lighting {
  const name = periodFor(hour);
  return { name, preset: LIGHTING_PRESETS[name] };
}

export function hourOf(date: Date): number {
  return date.getHours() + date.getMinutes() / 60;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function mixHex(a: string, b: string, k: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const c = (x: number, y: number): string =>
    Math.round(x + (y - x) * k)
      .toString(16)
      .padStart(2, '0');
  return `#${c(ar, br)}${c(ag, bg)}${c(ab, bb)}`.toUpperCase();
}

const mix = (a: number, b: number, k: number): number =>
  k <= 0 ? a : k >= 1 ? b : a + (b - a) * k;

// The atmosphere (window light, shade, monitor glow, grade) k of the way from `a` to `b`.
export function mixAtmosphere(
  a: AtmospherePreset,
  b: AtmospherePreset,
  k: number,
): AtmospherePreset {
  const t = Math.min(1, Math.max(0, k));
  return {
    sun: mixHex(a.sun, b.sun, t),
    patch: mix(a.patch, b.patch, t),
    beam: mix(a.beam, b.beam, t),
    motes: mix(a.motes, b.motes, t),
    shade: mix(a.shade, b.shade, t),
    monitor: mix(a.monitor, b.monitor, t),
    grade: {
      tint: mixHex(a.grade.tint, b.grade.tint, t),
      shadow: mixHex(a.grade.shadow, b.grade.shadow, t),
      shadowLift: mix(a.grade.shadowLift, b.grade.shadowLift, t),
      highlight: mixHex(a.grade.highlight, b.grade.highlight, t),
      highlightAmount: mix(a.grade.highlightAmount, b.grade.highlightAmount, t),
      contrast: mix(a.grade.contrast, b.grade.contrast, t),
    },
  };
}

export function mixPresets(a: LightingPreset, b: LightingPreset, k: number): LightingPreset {
  const t = Math.min(1, Math.max(0, k));
  return {
    atmosphere: mixAtmosphere(a.atmosphere, b.atmosphere, t),
    keyColor: mixHex(a.keyColor, b.keyColor, t),
    keyIntensity: mix(a.keyIntensity, b.keyIntensity, t),
    keyOffset: [
      mix(a.keyOffset[0], b.keyOffset[0], t),
      mix(a.keyOffset[1], b.keyOffset[1], t),
      mix(a.keyOffset[2], b.keyOffset[2], t),
    ],
    hemiSky: mixHex(a.hemiSky, b.hemiSky, t),
    hemiGround: mixHex(a.hemiGround, b.hemiGround, t),
    hemiIntensity: mix(a.hemiIntensity, b.hemiIntensity, t),
    window: mixHex(a.window, b.window, t),
    floorPatch: mix(a.floorPatch, b.floorPatch, t),
    background: mixHex(a.background, b.background, t),
    lamps: mix(a.lamps, b.lamps, t),
    saturation: mix(a.saturation, b.saturation, t),
  };
}

export class LightingFade {
  current: LightingPreset;
  private from: LightingPreset;
  private to: LightingPreset;
  private t = 1;
  private seeded = false;
  private name: TimeOfDayName | null = null;

  constructor(initial: LightingPreset = LIGHTING_PRESETS.day) {
    this.current = initial;
    this.from = initial;
    this.to = initial;
  }

  // Head for a period's preset. Returns true if this started (or snapped to) a new target.
  setTarget(next: Lighting, instant = false): boolean {
    if (next.name === this.name) return false;
    this.name = next.name;
    this.from = this.current;
    this.to = next.preset;
    if (!this.seeded || instant) {
      this.seeded = true;
      this.t = 1;
      this.current = next.preset;
      this.from = next.preset;
      return true;
    }
    this.t = 0;
    return true;
  }

  get fading(): boolean {
    return this.t < 1;
  }

  /** the period currently being shown (or faded to) */
  get period(): TimeOfDayName | null {
    return this.name;
  }

  /** Advance the fade; returns true while something changed this step */
  step(dt: number): boolean {
    if (this.t >= 1) return false;
    this.t = Math.min(1, this.t + dt / CROSSFADE_SECONDS);
    // Smoothstep so the fade eases in and out
    const k = this.t * this.t * (3 - 2 * this.t);
    this.current = this.t >= 1 ? this.to : mixPresets(this.from, this.to, k);
    return true;
  }
}
