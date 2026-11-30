// Time-of-day lighting.

import {
  LIGHTING_PRESETS,
  type AtmospherePreset,
  type LightingPreset,
  type TimeOfDayName,
} from '../../../shared/theme/sceneTokens';

export const CROSSFADE_SECONDS = 4;
// How often (ms) the scene re-checks the clock.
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

export const BLENDS: readonly {
  from: TimeOfDayName;
  to: TimeOfDayName;
  start: number;
  end: number;
}[] = [
  { from: 'night', to: 'morning', start: 5, end: 7 },
  { from: 'morning', to: 'day', start: 9.25, end: 10.75 },
  { from: 'day', to: 'golden', start: 15.25, end: 16.75 },
  { from: 'golden', to: 'night', start: 18.25, end: 19.75 },
];

export interface SkyBlend {
  a: TimeOfDayName;
  b: TimeOfDayName;
  k: number;
  name: TimeOfDayName;
}

const smoothstep = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

export function blendAt(hour: number): SkyBlend {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 12;
  for (const b of BLENDS) {
    if (h >= b.start && h < b.end) {
      const k = smoothstep((h - b.start) / (b.end - b.start));
      return { a: b.from, b: b.to, k, name: k < 0.5 ? b.from : b.to };
    }
  }
  const name = periodFor(h);
  return { a: name, b: name, k: 0, name };
}

/** the preset a blend asks for (the shared preset object itself when it is pure: no allocation) */
export function presetFor(blend: SkyBlend): LightingPreset {
  if (blend.k <= 0 || blend.a === blend.b) return LIGHTING_PRESETS[blend.a];
  if (blend.k >= 1) return LIGHTING_PRESETS[blend.b];
  return mixPresets(LIGHTING_PRESETS[blend.a], LIGHTING_PRESETS[blend.b], blend.k);
}

export function blendKey(blend: SkyBlend): string {
  if (blend.k <= 0 || blend.a === blend.b) return blend.a;
  return `${blend.a}>${blend.b}@${Math.round(blend.k * 2000)}`;
}

export type BlendMove = 'snap' | 'fade' | 'follow';

export interface Lighting {
  name: TimeOfDayName;
  preset: LightingPreset;
}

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

// Linear mix of two #rrggbb colours in sRGB (fine for lighting presets this close together).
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

/** A preset k of the way (0..1) from `a` to `b` */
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
  private key: string | null = null;

  constructor(initial: LightingPreset = LIGHTING_PRESETS.day) {
    this.current = initial;
    this.from = initial;
    this.to = initial;
  }

  setTarget(next: Lighting, instant = false): boolean {
    if (next.name === this.name && this.key === next.name) return false;
    this.name = next.name;
    this.key = next.name;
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

  setBlend(blend: SkyBlend, how: BlendMove): boolean {
    const key = blendKey(blend);
    if (key === this.key) return false;
    this.key = key;
    this.name = blend.name;
    const preset = presetFor(blend);
    if (!this.seeded || how === 'snap') {
      this.seeded = true;
      this.t = 1;
      this.current = preset;
      this.from = preset;
      this.to = preset;
      return true;
    }
    if (how === 'fade') {
      this.from = this.current;
      this.to = preset;
      this.t = 0;
      return true;
    }
    this.to = preset;
    if (this.t >= 1) {
      this.current = preset;
      this.from = preset;
    }
    return true;
  }

  get target(): LightingPreset {
    return this.to;
  }

  get fading(): boolean {
    return this.t < 1;
  }

  get period(): TimeOfDayName | null {
    return this.name;
  }

  step(dt: number): boolean {
    if (this.t >= 1) return false;
    this.t = Math.min(1, this.t + dt / CROSSFADE_SECONDS);
    // Smoothstep so the fade eases in and out.
    const k = this.t * this.t * (3 - 2 * this.t);
    this.current = this.t >= 1 ? this.to : mixPresets(this.from, this.to, k);
    return true;
  }
}
