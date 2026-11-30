// The pure heart of the ambience layer

import type { AmbientKind, AmbientSource } from './ambientSources';
import { clamp, smoothstep } from './rng';

export type BedKind = AmbientKind | 'room';

export const AMBIENT_KINDS: readonly AmbientKind[] = [
  'waterfall',
  'stream',
  'fountain',
  'rain',
  'wind',
  'leaves',
  'birds',
  'night-insects',
  'waves',
  'city',
  'fire',
];
export const BED_KINDS: readonly BedKind[] = [...AMBIENT_KINDS, 'room'];

export function normalizeHour(hour: number): number {
  if (!Number.isFinite(hour)) return 12;
  return ((hour % 24) + 24) % 24;
}

export function nightness(hour: number): number {
  const h = normalizeHour(hour);
  if (h >= 12) return smoothstep(18.5, 20.5, h);
  return 1 - smoothstep(5, 6.5, h);
}

const BIRD_DAY: readonly (readonly [number, number])[] = [
  [4.5, 0],
  [5.5, 0.7],
  [6.5, 1],
  [9, 1],
  [11, 0.7],
  [15, 0.65],
  [17, 0.9],
  [19, 0.75],
  [20.5, 0],
];

export function birdActivity(hour: number): number {
  const h = normalizeHour(hour);
  const first = BIRD_DAY[0]!;
  const last = BIRD_DAY[BIRD_DAY.length - 1]!;
  if (h <= first[0] || h >= last[0]) return 0;
  for (let i = 1; i < BIRD_DAY.length; i++) {
    const b = BIRD_DAY[i]!;
    if (h <= b[0]) {
      const a = BIRD_DAY[i - 1]!;
      const t = (h - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return 0;
}

export const BED_TRIM_DB: Readonly<Record<BedKind, number>> = {
  waterfall: -6,
  stream: -6,
  fountain: -2,
  rain: -1,
  wind: -3,
  leaves: -4,
  birds: 0,
  'night-insects': -2,
  waves: 0,
  city: -6,
  fire: -2,
  room: -10,
};

const dbToLinear = (db: number): number => Math.pow(10, db / 20);

/** Presence (what the scene publishes) to amplitude */
export const LEVEL_EXPONENT = 1.25;
export const levelToGain = (level: number): number => Math.pow(clamp(level, 0, 1), LEVEL_EXPONENT);

export const FALLBACK_LEVEL = { birds: 0.6, insects: 0.5, room: 0.6 } as const;
export const ROOM_GONE_AT = 0.5;
// Rain hushes the birds and crickets by up to this much; a strong wind hushes the birds.
const RAIN_HUSH = 0.85;
const WIND_HUSH = 0.3;
/** The power sum of all the beds' gains is held to this (1 = one bed at full presence) */
export const TOTAL_POWER_CAP = 1.7;
export const ACTIVE_ON = 0.01;
export const ACTIVE_OFF = 0.0015;

export interface FallbackSet {
  room: boolean;
  birds: boolean;
  insects: boolean;
}
export type Fallback = boolean | Partial<FallbackSet>;

export function fallbackSet(f: Fallback): FallbackSet {
  if (typeof f === 'boolean') return { room: f, birds: f, insects: f };
  return { room: f.room === true, birds: f.birds === true, insects: f.insects === true };
}

export interface MixerInput {
  sources: readonly AmbientSource[];
  /** Hour of the day 0..24 (fractions allowed) */
  hour: number;
  allowed: boolean;
  fallback: Fallback;
}

export interface BedTarget {
  level: number;
  gain: number;
  pan: number;
}
export type MixTargets = Record<BedKind, BedTarget>;

const emptyTarget = (): BedTarget => ({ level: 0, gain: 0, pan: 0 });
export function emptyTargets(): MixTargets {
  const out = {} as MixTargets;
  for (const kind of BED_KINDS) out[kind] = emptyTarget();
  return out;
}

function merge(
  sources: readonly AmbientSource[],
): Map<AmbientKind, { level: number; pan: number }> {
  const out = new Map<AmbientKind, { level: number; pan: number }>();
  const acc = new Map<AmbientKind, { rest: number; panSum: number; weight: number }>();
  for (const s of sources) {
    const level = clamp(s.level, 0, 1);
    if (level <= 0) continue;
    const a = acc.get(s.kind) ?? { rest: 1, panSum: 0, weight: 0 };
    a.rest *= 1 - level;
    a.panSum += clamp(s.pan, -1, 1) * level;
    a.weight += level;
    acc.set(s.kind, a);
  }
  for (const [kind, a] of acc)
    out.set(kind, { level: 1 - a.rest, pan: a.weight > 0 ? a.panSum / a.weight : 0 });
  return out;
}

const PLACE_KINDS: readonly AmbientKind[] = [
  'waterfall',
  'stream',
  'fountain',
  'rain',
  'wind',
  'waves',
  'city',
  'fire',
  'leaves',
];

export function computeTargets(input: MixerInput): MixTargets {
  const out = emptyTargets();
  if (!input.allowed) return out;
  const hour = normalizeHour(input.hour);
  const night = nightness(hour);
  const birdsDay = birdActivity(hour);
  const published = merge(input.sources);
  const level = (kind: AmbientKind): number => published.get(kind)?.level ?? 0;

  const rainHush = 1 - RAIN_HUSH * level('rain');
  const windHush = 1 - WIND_HUSH * level('wind');
  const levels: Record<BedKind, number> = {
    waterfall: level('waterfall'),
    stream: level('stream'),
    fountain: level('fountain'),
    rain: level('rain'),
    wind: level('wind'),
    leaves: level('leaves'),
    birds: level('birds') * birdsDay * rainHush * windHush,
    'night-insects': level('night-insects') * night * rainHush,
    waves: level('waves'),
    city: level('city') * (1 - 0.3 * night),
    fire: level('fire'),
    room: 0,
  };

  const fallback = fallbackSet(input.fallback);
  if (fallback.birds && !published.has('birds'))
    levels.birds = FALLBACK_LEVEL.birds * birdsDay * rainHush * windHush;
  if (fallback.insects && !published.has('night-insects')) {
    levels['night-insects'] = FALLBACK_LEVEL.insects * night * rainHush;
  }
  if (fallback.room) {
    let rest = 1;
    for (const kind of PLACE_KINDS) rest *= 1 - clamp(levels[kind], 0, 1);
    levels.room = FALLBACK_LEVEL.room * (1 - smoothstep(0.05, ROOM_GONE_AT, 1 - rest));
  }

  let power = 0;
  const gains = {} as Record<BedKind, number>;
  for (const kind of BED_KINDS) {
    gains[kind] = levelToGain(levels[kind]) * dbToLinear(BED_TRIM_DB[kind]);
    power += gains[kind] * gains[kind];
  }
  const scale = power > TOTAL_POWER_CAP ? Math.sqrt(TOTAL_POWER_CAP / power) : 1;
  for (const kind of BED_KINDS) {
    out[kind] = {
      level: clamp(levels[kind], 0, 1),
      gain: gains[kind] * scale,
      pan: kind === 'room' ? 0 : (published.get(kind as AmbientKind)?.pan ?? 0),
    };
  }
  return out;
}

/** Time constants (seconds) */
export const RISE_TC = 1.8;
export const FALL_TC = 2.6;
export const SILENCE_TC = 0.5;
export const PAN_TC = 1.5;

export interface BedFrame {
  /** Presence now (it glides in and out with the gain) */
  level: number;
  want: number;
  gain: number;
  pan: number;
  // Should this bed exist? (Rises above ACTIVE_ON, stays until it has faded below ACTIVE_OFF.)
  active: boolean;
}
export type MixFrame = Record<BedKind, BedFrame>;

export function glide(value: number, target: number, dt: number, tc: number): number {
  if (dt <= 0) return value;
  return value + (target - value) * (1 - Math.exp(-dt / Math.max(1e-3, tc)));
}

// Keeps each bed's real level and pan and moves them toward the targets
export class AmbientMixer {
  private readonly state: MixFrame = (() => {
    const s = {} as MixFrame;
    for (const kind of BED_KINDS) s[kind] = { level: 0, want: 0, gain: 0, pan: 0, active: false };
    return s;
  })();

  step(input: MixerInput, dtSec: number): MixFrame {
    const targets = computeTargets(input);
    for (const kind of BED_KINDS) {
      const bed = this.state[kind];
      const target = targets[kind];
      const rising = target.gain > bed.gain;
      const tc = !input.allowed ? SILENCE_TC : rising ? RISE_TC : FALL_TC;
      bed.gain = glide(bed.gain, target.gain, dtSec, tc);
      bed.level = glide(bed.level, target.level, dtSec, tc);
      bed.want = target.level;
      // a bed that is not running yet takes its place at once; one that is playing drifts there
      bed.pan = bed.active ? glide(bed.pan, target.pan, dtSec, PAN_TC) : target.pan;
      if (bed.gain < ACTIVE_OFF && target.gain < ACTIVE_ON) {
        bed.gain = 0;
        bed.level = 0;
        bed.want = 0;
        bed.active = false;
      } else if (target.gain >= ACTIVE_ON) {
        bed.active = true;
      }
    }
    return this.snapshot();
  }

  snapshot(): MixFrame {
    const out = {} as MixFrame;
    for (const kind of BED_KINDS) out[kind] = { ...this.state[kind] };
    return out;
  }

  /** True while any bed is running or on its way in */
  get anyActive(): boolean {
    return BED_KINDS.some((k) => this.state[k].active);
  }

  reset(): void {
    for (const kind of BED_KINDS)
      this.state[kind] = { level: 0, want: 0, gain: 0, pan: 0, active: false };
  }
}

export interface AmbienceLevels {
  master: number;
  // The Ambience volume, 0..1.
  ambience: number;
  ambienceOn: boolean;
  muted: boolean;
  musicInDeskMode: boolean;
}

export function ambienceAllowed(levels: AmbienceLevels, deskMode: boolean): boolean {
  if (!levels.ambienceOn || levels.muted || levels.master <= 0 || levels.ambience <= 0)
    return false;
  return !deskMode || levels.musicInDeskMode;
}
