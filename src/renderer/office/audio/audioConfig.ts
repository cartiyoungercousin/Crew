// Types and pure helpers for assets/audio/audio.json (moods, tracks and sound events).

import type { PlaylistMood } from './mood';

export type CutoffSpec =
  number | { min: number; max: number; scaleWith: 'working'; from: number; to: number };

export interface TrackCondition {
  /** Inclusive range of working agents this track suits */
  working?: [number, number];
  daytimeOnly?: boolean;
}

export interface MoodTrack {
  track: string;
  when?: TrackCondition;
  gainDb: number;
  lowpassHz: CutoffSpec;
  rate: number;
}

export interface MoodDef {
  tracks: MoodTrack[];
}

export interface SfxEventDef {
  files: string[];
  gainDb: number;
  pitchVariance?: number;
  /** Base playback rate (pitch) of every play, 0.5..1.5 (default 1). Below 1 is lower and warmer. */
  rate?: number;
  maxPerSecond?: number;
  repeat?: { count: number; gapMs: number };
  layers?: string[];
  kind?: 'stinger';
  stepped?: boolean;
  lowpassHz?: number;
}

export interface AudioConfig {
  crossfadeSec: number;
  minStateHoldSec: number;
  tracks: Record<string, string>;
  moods: Record<string, MoodDef>;
  events: Record<string, SfxEventDef>;
}

export const MIN_CROSSFADE_SEC = 3;
export const MAX_CROSSFADE_SEC = 6;

// Decibels to a linear gain.
export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function sliderGain(value: number): number {
  return Math.pow(Math.min(1, Math.max(0, value)), 0.6);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function crossfadeSeconds(config: Pick<AudioConfig, 'crossfadeSec'>): number {
  return clamp(config.crossfadeSec, MIN_CROSSFADE_SEC, MAX_CROSSFADE_SEC);
}

export function cutoffFor(spec: CutoffSpec, working: number): number {
  if (typeof spec === 'number') return spec;
  const span = spec.to - spec.from;
  const t = span <= 0 ? 1 : clamp((working - spec.from) / span, 0, 1);
  return spec.min + (spec.max - spec.min) * t;
}

export interface TrackContext {
  working: number;
  night: boolean;
}

function matches(when: TrackCondition | undefined, ctx: TrackContext): boolean {
  if (!when) return true;
  if (when.daytimeOnly && ctx.night) return false;
  if (when.working && (ctx.working < when.working[0] || ctx.working > when.working[1]))
    return false;
  return true;
}

export function eligibleTracks(
  config: AudioConfig,
  mood: PlaylistMood,
  ctx: TrackContext,
): MoodTrack[] {
  const all = config.moods[mood]?.tracks ?? [];
  const exact = all.filter((t) => matches(t.when, ctx));
  if (exact.length > 0) return exact;
  const daytime = all.filter((t) => !(t.when?.daytimeOnly && ctx.night));
  return daytime.length > 0 ? daytime : all;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

function parseCutoff(v: unknown): CutoffSpec {
  if (typeof v === 'number' && v > 0) return v;
  if (isObj(v)) {
    return {
      min: num(v['min'], 1800),
      max: num(v['max'], 16000),
      scaleWith: 'working',
      from: num(v['from'], 1),
      to: num(v['to'], 5),
    };
  }
  return 16000;
}

function parseCondition(v: unknown): TrackCondition | undefined {
  if (!isObj(v)) return undefined;
  const out: TrackCondition = {};
  const w = v['working'];
  if (Array.isArray(w) && w.length === 2 && w.every((n) => typeof n === 'number')) {
    out.working = [w[0] as number, w[1] as number];
  }
  if (v['daytimeOnly'] === true) out.daytimeOnly = true;
  return out;
}

/** read audio.json. Anything malformed is dropped (never throws); null if it is not an object. */
export function parseAudioConfig(raw: unknown): AudioConfig | null {
  if (!isObj(raw)) return null;
  const tracks: Record<string, string> = {};
  if (isObj(raw['tracks'])) {
    for (const [key, value] of Object.entries(raw['tracks'])) {
      if (isObj(value) && typeof value['id'] === 'string') tracks[key] = value['id'];
    }
  }
  const moods: Record<string, MoodDef> = {};
  if (isObj(raw['moods'])) {
    for (const [name, value] of Object.entries(raw['moods'])) {
      if (!isObj(value) || !Array.isArray(value['tracks'])) continue;
      const list: MoodTrack[] = [];
      for (const t of value['tracks']) {
        if (!isObj(t) || typeof t['track'] !== 'string' || !(t['track'] in tracks)) continue;
        const when = parseCondition(t['when']);
        list.push({
          track: t['track'],
          ...(when ? { when } : {}),
          gainDb: num(t['gainDb'], -18),
          lowpassHz: parseCutoff(t['lowpassHz']),
          rate: clamp(num(t['rate'], 1), 0.5, 2),
        });
      }
      moods[name] = { tracks: list };
    }
  }
  const events: Record<string, SfxEventDef> = {};
  if (isObj(raw['events'])) {
    for (const [name, value] of Object.entries(raw['events'])) {
      if (!isObj(value)) continue;
      const files = Array.isArray(value['files'])
        ? value['files'].filter((f): f is string => typeof f === 'string')
        : [];
      const layers = Array.isArray(value['layers'])
        ? value['layers'].filter((f): f is string => typeof f === 'string')
        : undefined;
      const rep = value['repeat'];
      const repeat = isObj(rep)
        ? {
            count: clamp(Math.round(num(rep['count'], 1)), 1, 4),
            gapMs: clamp(num(rep['gapMs'], 140), 40, 1000),
          }
        : undefined;
      const def: SfxEventDef = { files, gainDb: num(value['gainDb'], -12) };
      if (typeof value['pitchVariance'] === 'number') def.pitchVariance = value['pitchVariance'];
      if (typeof value['rate'] === 'number' && Number.isFinite(value['rate'])) {
        def.rate = clamp(value['rate'], 0.5, 1.5);
      }
      if (typeof value['maxPerSecond'] === 'number' && value['maxPerSecond'] > 0) {
        def.maxPerSecond = value['maxPerSecond'];
      }
      if (repeat) def.repeat = repeat;
      if (layers && layers.length > 0) def.layers = layers;
      if (value['kind'] === 'stinger') def.kind = 'stinger';
      events[name] = def;
    }
  }
  return {
    crossfadeSec: num(raw['crossfadeSec'], 4),
    minStateHoldSec: num(raw['minStateHoldSec'], 10),
    tracks,
    moods,
    events,
  };
}
