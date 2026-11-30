import { clamp, createRng, lerp, range, type Rng } from './rng';
import type { Season } from './motion';

export type WeatherKind = 'rain' | 'snow';
export const WEATHER_KINDS: readonly WeatherKind[] = ['rain', 'snow'];

// The most sprites a weather day ever draws (one instanced batch, shared with the vignettes'
// particles)
export const WEATHER_MAX_PARTICLES = 140;
export const WEATHER_FADE_IN = 12;
export const WEATHER_FADE_OUT = 14;
// Seconds a suspended weather day fades before it is dropped.
export const WEATHER_SUSPEND_FADE = 1.6;
export const WEATHER_RETRY_SECONDS = 6;
export const WEATHER_PER_DAY = 2;
// Seconds of allowed time: the delay before the first weather day, the gap after each, and how long
// one lasts.
export const WEATHER_TIMING = {
  first: [600, 1800],
  every: [2400, 6000],
  duration: [150, 420],
} as const;

export interface WeatherSpec {
  sprite: string;
  count: number;
  size: [number, number];
  speed: [number, number];
  slant: number;
  sway: [number, number];
  alpha: number;
  /** Tint (0xRRGGBB) by day and by night */
  tint: { day: number; night: number };
  gloom: number;
}

export const WEATHER_SPECS: Readonly<Record<WeatherKind, WeatherSpec>> = {
  rain: {
    sprite: 'rain',
    count: 96,
    size: [0.8, 1.45],
    speed: [520, 900],
    slant: 0.16,
    sway: [0, 1],
    alpha: 0.78,
    tint: { day: 0x6b8fbb, night: 0xaebfe6 },
    gloom: 0.55,
  },
  snow: {
    sprite: 'flake',
    count: 120,
    size: [0.7, 1.7],
    speed: [22, 58],
    slant: 0.03,
    sway: [16, 5.5],
    alpha: 1,
    tint: { day: 0xcfe3f6, night: 0xe8f0ff },
    gloom: 0.3,
  },
};

/** Which weather a season can have, with weights: snow only in winter; a winter day is mostly snow */
export function weatherChoices(season: Season): { kind: WeatherKind; weight: number }[] {
  if (season === 'winter')
    return [
      { kind: 'snow', weight: 3 },
      { kind: 'rain', weight: 1 },
    ];
  return [{ kind: 'rain', weight: 1 }];
}

// 0..1: in over WEATHER_FADE_IN s, out over WEATHER_FADE_OUT s, and held down by the gate's
// suspension.
export function weatherAmount(t: number, duration: number, suspended: number): number {
  const fadeIn = clamp(t / WEATHER_FADE_IN, 0, 1);
  const fadeOut = clamp((duration - t) / WEATHER_FADE_OUT, 0, 1);
  const hold = 1 - clamp(suspended / WEATHER_SUSPEND_FADE, 0, 1);
  const a = Math.min(fadeIn, fadeOut) * hold;
  return a * a * (3 - 2 * a);
}

export interface WeatherContext {
  // vignettes may play (the gate).
  allowed: boolean;
  season: Season;
  day: number;
  /** A `dry` vignette is playing: a weather day waits for it to end */
  dryBusy?: boolean;
}

export class WeatherScheduler {
  kind: WeatherKind | null = null;
  /** Seconds of active time since it started, and how long it lasts */
  t = 0;
  duration = 0;
  suspended = 0;
  private readonly rng: Rng;
  private countdown: number;
  private readonly today = { day: Number.NaN, count: 0 };

  constructor(seed = 1) {
    this.rng = createRng(seed ^ 0x5eed);
    this.countdown = range(this.rng, ...WEATHER_TIMING.first);
  }

  get active(): boolean {
    return this.kind !== null;
  }

  get amount(): number {
    return this.kind ? weatherAmount(this.t, this.duration, this.suspended) : 0;
  }

  // Advance by dt seconds. Returns the kind that started this tick, if any.
  tick(dt: number, ctx: WeatherContext): WeatherKind | null {
    if (!ctx.allowed) {
      if (this.kind) {
        this.suspended += dt;
        if (this.suspended >= WEATHER_SUSPEND_FADE) this.end();
      }
      return null;
    }
    if (this.kind) {
      this.suspended = 0;
      this.t += dt;
      if (this.t >= this.duration) this.end();
      return null;
    }
    this.countdown -= dt;
    if (this.countdown > 0) return null;
    if (this.today.day !== ctx.day) {
      this.today.day = ctx.day;
      this.today.count = 0;
    }
    if (this.today.count >= WEATHER_PER_DAY) {
      // enough for today: look again in a while (the next day's counter starts fresh)
      this.countdown = 900;
      return null;
    }
    if (ctx.dryBusy) {
      this.countdown = WEATHER_RETRY_SECONDS;
      return null;
    }
    const choices = weatherChoices(ctx.season);
    const total = choices.reduce((s, c) => s + c.weight, 0);
    let pick = this.rng() * total;
    let kind = choices[choices.length - 1]!.kind;
    for (const c of choices) {
      pick -= c.weight;
      if (pick <= 0) {
        kind = c.kind;
        break;
      }
    }
    this.today.count++;
    this.begin(kind);
    return kind;
  }

  force(kind: WeatherKind, seconds?: number): boolean {
    if (this.kind) return false;
    this.begin(kind, seconds);
    return true;
  }

  // Forget the weather (graphics turned down, motion reduced).
  clear(): void {
    if (this.kind) this.end();
  }

  private begin(kind: WeatherKind, seconds?: number): void {
    this.kind = kind;
    this.t = 0;
    this.suspended = 0;
    this.duration = seconds ?? range(this.rng, ...WEATHER_TIMING.duration);
  }

  private end(): void {
    this.kind = null;
    this.t = 0;
    this.suspended = 0;
    this.countdown = range(this.rng, ...WEATHER_TIMING.every);
  }
}

export interface WeatherSeed {
  x: number;
  y0: number;
  depth: number;
  // A sway phase and a little alpha variety.
  phase: number;
  shade: number;
}

export function layoutWeather(
  kind: WeatherKind,
  count = WEATHER_SPECS[kind].count,
  seed = 41,
): WeatherSeed[] {
  const n = Math.min(WEATHER_MAX_PARTICLES, count);
  const rng = createRng(seed + (kind === 'rain' ? 0 : 1000));
  const out: WeatherSeed[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      x: rng(),
      y0: rng(),
      depth: rng(),
      phase: rng() * Math.PI * 2,
      shade: 0.65 + rng() * 0.35,
    });
  }
  return out;
}

export interface WeatherOut {
  x: number;
  y: number;
  scale: number;
  rot: number;
  alpha: number;
}

export function weatherTint(spec: WeatherSpec, night: number): number {
  const k = clamp(night, 0, 1);
  const channel = (shift: number) =>
    Math.round(lerp((spec.tint.day >> shift) & 0xff, (spec.tint.night >> shift) & 0xff, k));
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

// How many of a field's particles are drawn at a given amount (the density grows with it).
export function weatherCount(total: number, amount: number): number {
  return Math.min(total, Math.ceil(total * clamp(amount, 0, 1)));
}

export function weatherParticle(
  spec: WeatherSpec,
  s: WeatherSeed,
  t: number,
  W: number,
  H: number,
  k: number,
  amount: number,
  out: WeatherOut,
): WeatherOut {
  const pad = 36 * k;
  const length = H + pad * 2;
  const speed = lerp(spec.speed[0], spec.speed[1], s.depth) * k;
  const fall = (((s.y0 + (t * speed) / length) % 1) + 1) % 1;
  out.y = fall * length - pad;
  const lean = spec.slant * length;
  out.x = s.x * (W + lean) - lean + spec.slant * fall * length;
  if (spec.sway[0] > 0) {
    out.x +=
      spec.sway[0] *
      k *
      Math.sin((t / spec.sway[1]) * Math.PI * 2 + s.phase) *
      (0.5 + s.depth * 0.5);
  }
  out.scale = lerp(spec.size[0], spec.size[1], s.depth);
  // a streak leans the way it falls (down and to the right)
  out.rot = spec.slant > 0.1 ? (-Math.atan(spec.slant) * 180) / Math.PI : 0;
  const edge = Math.min(1, fall * 12) * Math.min(1, (1 - fall) * 12);
  out.alpha = spec.alpha * s.shade * (0.55 + 0.45 * s.depth) * edge * amount;
  return out;
}
