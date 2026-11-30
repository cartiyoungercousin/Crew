import type { SkyMode } from '@shared/settings';
import { hourOf } from './timeOfDay';

export const GOLDEN_HOUR = 17.5;
export const SKY_MODE_HOURS: Readonly<Record<Exclude<SkyMode, 'clock'>, number>> = {
  golden: GOLDEN_HOUR,
  day: 13,
  night: 22,
};

/** The golden hold before the drift starts (ms) */
export const INTRO_HOLD_MS = 20_000;
export const INTRO_MS_PER_HOUR = 45_000;
export const INTRO_MIN_MS = 90_000;
export const INTRO_MAX_MS = 300_000;
// Below this many hours apart there is nothing to drift (it already is golden hour).
export const INTRO_MIN_HOURS = 0.05;
export const DRIFT_EVALUATE_MS = 250;
export const CLOCK_EVALUATE_MS = 60_000;

export function wrapHour(hour: number): number {
  if (!Number.isFinite(hour)) return 12;
  return ((hour % 24) + 24) % 24;
}

// The signed shortest way round the clock from `from` to `to`, in hours (-12, 12].
export function arc(from: number, to: number): number {
  let d = wrapHour(to) - wrapHour(from);
  if (d > 12) d -= 24;
  if (d <= -12) d += 24;
  return d;
}

export function smootherstep(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

export interface IntroPlan {
  startMs: number;
  fromHour: number;
  /** The real hour when it began; the target follows the real clock from there */
  realAtStart: number;
  /** The way round to the real hour at the start (signed hours) */
  delta: number;
  holdMs: number;
  driftMs: number;
}

export function driftMsFor(hours: number): number {
  return Math.min(INTRO_MAX_MS, Math.max(INTRO_MIN_MS, Math.abs(hours) * INTRO_MS_PER_HOUR));
}

export function planIntro(startMs: number, realHour: number, reduced: boolean): IntroPlan | null {
  if (reduced) return null;
  const delta = arc(GOLDEN_HOUR, realHour);
  if (Math.abs(delta) < INTRO_MIN_HOURS) return null;
  return {
    startMs,
    fromHour: GOLDEN_HOUR,
    realAtStart: wrapHour(realHour),
    delta,
    holdMs: INTRO_HOLD_MS,
    driftMs: driftMsFor(delta),
  };
}

export function introTotalMs(plan: IntroPlan): number {
  return plan.holdMs + plan.driftMs;
}

/** How far through the drift (0..1, eased) the intro is at `nowMs` */
export function introProgress(plan: IntroPlan, nowMs: number): number {
  const t = (nowMs - plan.startMs - plan.holdMs) / plan.driftMs;
  return smootherstep(t);
}

/** The intro is over (the scene shows the real time) */
export function introDone(plan: IntroPlan, nowMs: number): boolean {
  return nowMs - plan.startMs >= introTotalMs(plan);
}

export function introHour(plan: IntroPlan, nowMs: number, realHourNow: number): number {
  const delta = plan.delta + arc(plan.realAtStart, realHourNow);
  return wrapHour(plan.fromHour + delta * introProgress(plan, nowMs));
}

export interface SceneClockSources {
  now?: () => number;
  realHour?: () => number;
}

export class SceneClock {
  private mode: SkyMode = 'clock';
  private intro: IntroPlan | null = null;
  private gen = 0;
  private speed = 1;
  private pretendReal: number | null = null;
  private readonly now: () => number;
  private readonly realHourSrc: () => number;
  // Called once when the intro reaches the real time.
  onIntroDone: (() => void) | null = null;

  constructor(sources: SceneClockSources = {}) {
    this.now = sources.now ?? (() => Date.now());
    this.realHourSrc = sources.realHour ?? (() => hourOf(new Date()));
  }

  get skyMode(): SkyMode {
    return this.mode;
  }

  // Bumps when the hour jumps on purpose (mode change, intro start).
  get generation(): number {
    return this.gen;
  }

  setMode(mode: SkyMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.gen++;
    // picking a sky by hand ends the intro: the user has chosen what they want to see
    if (this.intro) this.finishIntro();
  }

  // Begin the first-run golden-hour intro.
  startIntro(reduced: boolean): boolean {
    if (this.mode !== 'clock') return false;
    this.intro = planIntro(this.elapsedNow(), this.realHour(), reduced);
    if (!this.intro) return false;
    this.gen++;
    return true;
  }

  // True while the intro is still holding or drifting.
  get drifting(): boolean {
    if (!this.intro) return false;
    if (this.mode === 'clock' && !introDone(this.intro, this.elapsedNow())) return true;
    this.finishIntro();
    return false;
  }

  get evaluateEveryMs(): number {
    return this.drifting ? DRIFT_EVALUATE_MS : CLOCK_EVALUATE_MS;
  }

  // The hour the scenes are lit for, now (0..24).
  hour(): number {
    if (this.mode !== 'clock') return SKY_MODE_HOURS[this.mode];
    const real = this.realHour();
    if (!this.intro) return real;
    const now = this.elapsedNow();
    if (introDone(this.intro, now)) {
      this.finishIntro();
      return this.realHour();
    }
    return introHour(this.intro, now, real);
  }

  get plan(): IntroPlan | null {
    return this.intro;
  }

  debugIntro({ realHour, speed = 1 }: { realHour?: number; speed?: number } = {}): boolean {
    this.pretendReal = realHour ?? null;
    this.speed = Math.max(0.01, speed);
    this.debugOffset = 0;
    this.intro = null;
    this.debugBase = this.now();
    const started = this.startIntro(false);
    if (!started) this.pretendReal = null;
    return started;
  }

  debugSeek(ms: number): void {
    if (!this.intro) return;
    this.debugOffset = ms - (this.elapsedNow() - this.intro.startMs) + this.debugOffset;
    this.gen++;
  }

  introTotalMs(): number {
    return this.intro ? introTotalMs(this.intro) : 0;
  }

  private debugBase = 0;
  private debugOffset = 0;

  private elapsedNow(): number {
    const now = this.now();
    if (this.speed === 1 && this.debugOffset === 0) return now;
    return this.debugBase + (now - this.debugBase) * this.speed + this.debugOffset;
  }

  private realHour(): number {
    return this.pretendReal ?? this.realHourSrc();
  }

  private finishIntro(): void {
    this.intro = null;
    this.speed = 1;
    this.debugOffset = 0;
    this.pretendReal = null;
    const done = this.onIntroDone;
    this.onIntroDone = null;
    done?.();
  }
}

export const sceneClock = new SceneClock();
