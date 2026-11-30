import type { AmbientSource } from '../../audio/ambience/ambientSources';
import type { Season } from './motion';
import type { IsletSound } from './islet';

export interface SceneSound {
  level: number;
  pan: number;
}

export interface AmbientInputs {
  on: boolean;
  reduced: boolean;
  night: number;
  season: Season;
  /** How hard it rains / snows now (0..1) */
  rain: number;
  snow: number;
  islet: readonly IsletSound[];
  flock: SceneSound;
  drifters: number;
  birds: SceneSound;
  road: SceneSound;
  pond: SceneSound;
  fire: SceneSound;
  gust: SceneSound;
  leafGust: SceneSound;
}

export const QUIET_SOUND: SceneSound = { level: 0, pan: 0 };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const round = (v: number) => Math.round(v * 50) / 50;

export function ambientSourcesOf(i: AmbientInputs): AmbientSource[] {
  if (!i.on) return [];
  const out: AmbientSource[] = [];
  const add = (kind: AmbientSource['kind'], level: number, pan = 0) => {
    const l = round(clamp01(level));
    if (l >= 0.02) out.push({ kind, level: l, pan: Math.round(Math.min(1, Math.max(-1, pan)) * 20) / 20 });
  };
  const day = clamp01(1 - i.night * 1.25);
  const dry = clamp01(1 - i.rain * 0.9);
  for (const s of i.islet) add(s.kind, s.level, s.pan);
  add('rain', i.rain * 0.9);
  const breeze = i.reduced ? 0 : 0.12 + 0.3 * i.gust.level + 0.2 * i.snow + 0.25 * i.leafGust.level;
  add('wind', breeze, i.gust.level > 0 ? i.gust.pan : 0);
  const leaves = i.season === 'autumn' ? 0.3 * i.drifters * day * dry : 0;
  add('leaves', Math.max(leaves, 0.55 * i.leafGust.level), i.leafGust.level > leaves ? i.leafGust.pan : 0);
  const flock = Math.max(0.5 * i.flock.level, 0.7 * i.birds.level);
  const birdPan = i.birds.level * 0.7 > i.flock.level * 0.5 ? i.birds.pan : i.flock.pan;
  add('birds', flock * day * dry, birdPan);
  const bugs = (i.season === 'winter' ? 0.12 : 0.6) * clamp01(i.night * 1.25 - 0.25) * dry;
  add('night-insects', bugs);
  add('waves', 0.5 * i.pond.level * dry, i.pond.pan);
  add('city', i.road.level === 0 ? 0 : 0.18 + 0.4 * i.road.level, i.road.pan);
  add('fire', 0.7 * i.fire.level, i.fire.pan);
  return out;
}

export function soundAt(xs: readonly number[], width: number, share = 1): SceneSound {
  if (xs.length === 0) return QUIET_SOUND;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return { level: clamp01(share), pan: Math.min(1, Math.max(-1, (mean / width) * 2 - 1)) };
}
