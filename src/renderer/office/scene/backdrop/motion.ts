// The backdrop's pure maths: parallax from the camera, star twinkle, motes, the hill silhouettes
// and the season

import type { ContrailTheme, DayAmbientTheme, HillRidge } from './theme';
import { clamp, createRng, hash01, lerp, range } from './rng';

export interface Offset2 {
  x: number;
  y: number;
}

export const PARALLAX_CLAMP = 40;

export interface Parallax {
  dx: number;
  dy: number;
  /** scale about the screen centre: 1 + (zoom - 1) * factor */
  scale: number;
}

export function parallaxFor(factor: number, pan: Offset2, zoomRatio: number): Parallax {
  return {
    dx: clamp(-pan.x * factor, -PARALLAX_CLAMP, PARALLAX_CLAMP),
    dy: clamp(-pan.y * factor, -PARALLAX_CLAMP, PARALLAX_CLAMP),
    scale: 1 + (zoomRatio - 1) * factor,
  };
}

export function panFromCamera(
  delta: readonly [number, number, number],
  right: readonly [number, number, number],
  up: readonly [number, number, number],
  pxPerUnit: number,
): Offset2 {
  const dot = (a: readonly number[], b: readonly number[]) =>
    a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  return { x: dot(delta, right) * pxPerUnit, y: -dot(delta, up) * pxPerUnit };
}

export interface StarSeed {
  x: number;
  y: number;
  size: number;
  twinkles: boolean;
  period: number;
  phase: number;
}

export function layoutStars(
  cfg: {
    count: number;
    twinkling: number;
    period: [number, number];
    size: [number, number];
    band: [number, number];
  },
  seed = 11,
): StarSeed[] {
  const rng = createRng(seed);
  const out: StarSeed[] = [];
  for (let i = 0; i < cfg.count; i++) {
    out.push({
      x: rng(),
      y: range(rng, cfg.band[0], cfg.band[1]),
      size: range(rng, cfg.size[0], cfg.size[1]),
      twinkles: i < cfg.twinkling,
      period: range(rng, cfg.period[0], cfg.period[1]),
      phase: rng() * Math.PI * 2,
    });
  }
  return out;
}

// Brightness of a twinkling star (0.25 .. 1): a sine over its own 3-7 s period.
export function twinkle(t: number, period: number, phase: number): number {
  return 0.625 + 0.375 * Math.sin((t / period) * Math.PI * 2 + phase);
}

export interface MoteSeed {
  x: number;
  y: number;
  size: number;
  rise: number;
  sway: number;
  swayPeriod: number;
  phase: number;
}

export function layoutMotes(
  cfg: { count: number; size: [number, number]; rise: number; sway: number },
  seed = 23,
): MoteSeed[] {
  const rng = createRng(seed);
  const out: MoteSeed[] = [];
  for (let i = 0; i < cfg.count; i++) {
    out.push({
      x: rng(),
      y: rng(),
      size: range(rng, cfg.size[0], cfg.size[1]),
      rise: cfg.rise * range(rng, 0.7, 1.3),
      sway: cfg.sway * range(rng, 0.6, 1),
      swayPeriod: range(rng, 5, 9),
      phase: rng() * Math.PI * 2,
    });
  }
  return out;
}

export function motePosition(m: MoteSeed, t: number, width: number, height: number): Offset2 {
  const span = height + 24;
  const rising = (((m.y * span - m.rise * t) % span) + span) % span;
  return {
    x: m.x * width + m.sway * Math.sin((t / m.swayPeriod) * Math.PI * 2 + m.phase),
    y: rising - 12,
  };
}

// The crest of a ridge at x (0..1 across the screen) as a fraction of the screen height from the
// top
export function ridgeY(ridge: Pick<HillRidge, 'base' | 'amp' | 'waves'>, x: number): number {
  let sum = 0;
  let weight = 0;
  for (const [freq, phase, w] of ridge.waves) {
    sum += w * Math.sin(x * freq * Math.PI * 2 + phase);
    weight += w;
  }
  return ridge.base - (ridge.amp * sum) / (weight || 1);
}

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];

export function seasonOf(date: Date): Season {
  const month = date.getMonth(); // 0 = January
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'winter';
}

export function dayKey(date: Date): number {
  const start = new Date(date.getFullYear(), 0, 1).getTime();
  return date.getFullYear() * 1000 + Math.floor((date.getTime() - start) / 86_400_000);
}

export function wrap(v: number, span: number): number {
  return ((v % span) + span) % span;
}

export function ambientAlphas(
  pal: { cloudAlpha?: number; driftAlpha?: number; birdAlpha?: number },
  reduced: boolean,
): { cloud: number; drift: number; bird: number } {
  return {
    cloud: pal.cloudAlpha ?? 0,
    drift: reduced ? 0 : (pal.driftAlpha ?? 0),
    bird: reduced ? 0 : (pal.birdAlpha ?? 0),
  };
}

// The time the layer is drawn at
export function ambientClock(time: number, reduced: boolean): number {
  return reduced ? 0 : time;
}

export interface CloudSeed {
  // where along the wrap span (0..1) it is at t = 0, and its height as a fraction of the screen.
  x: number;
  y: number;
  w: number;
  /** Index into the theme's cloud tiles */
  tile: number;
  speed: number;
  parallax: number;
  alpha: number;
}

export function layoutClouds(cfg: DayAmbientTheme['clouds'], seed = 41): CloudSeed[] {
  const rng = createRng(seed);
  const n = Math.max(0, Math.floor(cfg.count));
  const out: CloudSeed[] = [];
  for (let i = 0; i < n; i++) {
    // alternate the bands as evenly as farShare allows (a Bresenham step), so they do not clump
    const far = Math.floor((i + 1) * cfg.farShare) > Math.floor(i * cfg.farShare);
    const band = far ? cfg.far : cfg.near;
    // the golden ratio spreads the heights; a far cloud sits a little higher than a near one
    const along = (0.37 + i * 0.618034 + rng() * 0.08) % 1;
    const lo = cfg.band[0];
    const hi = cfg.band[1];
    out.push({
      x: (i + rng() * 0.8) / n,
      y: lo + (hi - lo) * (far ? along * 0.7 : 0.3 + along * 0.7),
      w: range(rng, band.width[0], band.width[1]),
      tile: i % Math.max(1, cfg.tiles.length),
      speed: range(rng, band.speed[0], band.speed[1]),
      parallax: band.parallax,
      alpha: band.alpha,
    });
  }
  return out;
}

export function cloudPosition(
  c: CloudSeed,
  t: number,
  width: number,
  height: number,
  pad: number,
  out: Offset2,
): void {
  const span = width + pad * 2;
  out.x = wrap(c.x * span + c.speed * t, span) - pad;
  out.y = c.y * height;
}

export interface DriftSeed {
  x: number;
  y: number;
  pick: number;
  /** A multiplier of the season's fall speed */
  speedK: number;
  sway: number;
  swayPeriod: number;
  tumblePeriod: number;
  phase: number;
  shade: number;
}

export function layoutDrifters(cfg: DayAmbientTheme['drift'], seed = 53): DriftSeed[] {
  const rng = createRng(seed);
  const n = Math.max(0, Math.floor(cfg.count));
  const out: DriftSeed[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      // stratified over the width so they do not bunch up; the height is free
      x: (i + rng() * 0.9) / n,
      y: rng(),
      pick: rng(),
      speedK: range(rng, 0.75, 1.25),
      sway: range(rng, cfg.sway[0], cfg.sway[1]),
      swayPeriod: range(rng, cfg.swayPeriod[0], cfg.swayPeriod[1]),
      tumblePeriod: range(rng, cfg.tumblePeriod[0], cfg.tumblePeriod[1]),
      phase: rng() * Math.PI * 2,
      shade: range(rng, 0.7, 1),
    });
  }
  return out;
}

export interface DriftSeasonMotion {
  fall: number;
  wind: number;
  tumble: number;
  flip: number;
}

export interface DriftOut extends Offset2 {
  rot: number;
  /** Width factor (1 = face on, smaller = turning edge-on) */
  flip: number;
}

export function driftPosition(
  d: DriftSeed,
  t: number,
  width: number,
  height: number,
  pad: number,
  season: DriftSeasonMotion,
  out: DriftOut,
): void {
  const spanX = width + pad * 2;
  const spanY = height + pad * 2;
  out.x =
    wrap(d.x * spanX + season.wind * t, spanX) -
    pad +
    d.sway * Math.sin((t / d.swayPeriod) * Math.PI * 2 + d.phase);
  out.y = wrap(d.y * spanY + season.fall * d.speedK * t, spanY) - pad;
  out.rot = season.tumble * Math.sin((t / d.tumblePeriod) * Math.PI * 2 + d.phase * 1.7);
  out.flip = 1 - season.flip * Math.abs(Math.sin((t / d.tumblePeriod) * Math.PI + d.phase));
}

export interface Flock {
  // which slot of the clock this crossing belongs to (a seed for its birds).
  slot: number;
  count: number;
  /** +1 flying to the right, -1 to the left */
  dir: number;
  progress: number;
  x: number;
  y: number;
  alpha: number;
}

export function flockAt(
  t: number,
  cfg: DayAmbientTheme['birds'],
  width: number,
  height: number,
  pad: number,
  out: Flock,
): boolean {
  if (t < 0 || cfg.flock[1] < 1) return false;
  const slot = Math.floor(t / cfg.slot);
  if (hash01(slot, 7002) < cfg.skip) return false;
  const spread = Math.max(0, cfg.slot - cfg.duration - cfg.minGap);
  const start = slot * cfg.slot + hash01(slot, 7001) * spread;
  const progress = (t - start) / cfg.duration;
  if (progress < 0 || progress > 1) return false;
  const dir = hash01(slot, 7003) < 0.5 ? 1 : -1;
  const lo = cfg.flock[0];
  const hi = cfg.flock[1];
  const y0 = lerp(cfg.band[0], cfg.band[1], hash01(slot, 7005));
  const slope = (hash01(slot, 7006) - 0.5) * 0.08;
  out.slot = slot;
  out.count = Math.min(hi, lo + Math.floor(hash01(slot, 7004) * (hi - lo + 1)));
  out.dir = dir;
  out.progress = progress;
  out.x = (dir > 0 ? -pad : width + pad) + dir * (width + pad * 2) * progress;
  // a gentle rise and fall as it goes, like wingbeats seen from far away
  out.y = (y0 + slope * (progress - 0.5)) * height + 3 * Math.sin(progress * Math.PI * 7);
  out.alpha = clamp(Math.min(progress, 1 - progress) / 0.08, 0, 1);
  return true;
}

export interface BirdOut extends Offset2 {
  frame: number;
  scale: number;
}

export function flockBird(
  f: Flock,
  i: number,
  t: number,
  cfg: Pick<DayAmbientTheme['birds'], 'spacing' | 'flap'>,
  k: number,
  out: BirdOut,
): void {
  const rank = (i + 1) >> 1;
  const side = i % 2 === 1 ? -1 : 1;
  const jitter = hash01(f.slot, i, 9001) - 0.5;
  out.x = f.x - f.dir * rank * cfg.spacing * k + jitter * 5 * k;
  out.y = f.y + side * rank * cfg.spacing * 0.45 * k + hash01(f.slot, i, 9002) * 4 * k;
  out.frame = Math.floor((t / cfg.flap) * 2 + hash01(f.slot, i, 9003) * 2) & 1;
  out.scale = 0.9 + 0.2 * hash01(f.slot, i, 9004);
}

export interface Trail {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  alpha: number;
}

/** The contrail at time t, if any (false = none; `out` is untouched) */
export function contrailAt(
  t: number,
  cfg: ContrailTheme,
  width: number,
  height: number,
  out: Trail,
): boolean {
  if (t < 0) return false;
  const slot = Math.floor(t / cfg.slot);
  if (hash01(slot, 8101) < cfg.skip) return false;
  const life = cfg.duration + cfg.linger;
  const start = slot * cfg.slot + hash01(slot, 8102) * Math.max(0, cfg.slot - life);
  const age = t - start;
  if (age < 0 || age > life) return false;
  const dir = hash01(slot, 8103) < 0.5 ? 1 : -1;
  const pad = width * 0.06;
  const xs = dir > 0 ? -pad : width + pad;
  const xe = dir > 0 ? width + pad : -pad;
  const ys = lerp(cfg.band[0], cfg.band[1], hash01(slot, 8104)) * height;
  const ye = ys + (hash01(slot, 8105) - 0.5) * 0.14 * height;
  const head = clamp(age / cfg.duration, 0, 1);
  const tail = clamp((age - cfg.linger) / cfg.duration, 0, 1);
  out.x0 = lerp(xs, xe, tail);
  out.y0 = lerp(ys, ye, tail);
  out.x1 = lerp(xs, xe, head);
  out.y1 = lerp(ys, ye, head);
  out.alpha = clamp(Math.min(age / 3, (life - age) / 8), 0, 1);
  return true;
}
