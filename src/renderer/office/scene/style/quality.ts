// automatic graphics quality step-down. Pure (no three.js), so it is unit-tested.

import type { GraphicsQuality } from '@shared/settings';

export const SLOW_FRAME_MS = 18;
export const SLOW_WINDOW_MS = 5000;

/** The next lower quality, or null at the bottom */
export function stepDown(quality: GraphicsQuality): GraphicsQuality | null {
  if (quality === 'high') return 'low';
  if (quality === 'low') return 'off';
  return null;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

export class QualityGovernor {
  private frames: { at: number; ms: number }[] = [];
  private windowStart = 0;

  reset(now = 0): void {
    this.frames = [];
    this.windowStart = now;
  }

  report(now: number, ms: number): boolean {
    if (this.windowStart === 0) this.windowStart = now;
    this.frames.push({ at: now, ms });
    while (this.frames.length > 0 && now - (this.frames[0]?.at ?? now) > SLOW_WINDOW_MS) {
      this.frames.shift();
    }
    if (now - this.windowStart < SLOW_WINDOW_MS || this.frames.length < 30) return false;
    if (median(this.frames.map((f) => f.ms)) > SLOW_FRAME_MS) {
      this.reset(now);
      return true;
    }
    return false;
  }
}

export const MAX_AUTO_STEP = 3;
export type AutoStep = 0 | 1 | 2 | 3;

export type LightDetail = 0 | 1 | 2 | 3;

export interface StepLook {
  ao: boolean;
  pixelRatioCap: number;
  // Backdrop vignettes (the large moving effects) may run.
  vignettes: boolean;
  light: LightDetail;
}

const STEP_LOOKS: readonly StepLook[] = [
  { ao: true, pixelRatioCap: 1.5, vignettes: true, light: 3 },
  { ao: false, pixelRatioCap: 1.5, vignettes: true, light: 2 },
  { ao: false, pixelRatioCap: 1, vignettes: false, light: 1 },
  { ao: false, pixelRatioCap: 0.75, vignettes: false, light: 0 },
];

export function lookForStep(step: number): StepLook {
  const i = Math.max(0, Math.min(MAX_AUTO_STEP, Math.floor(step)));
  return STEP_LOOKS[i] as StepLook;
}

export function lightDetailFor(
  setting: GraphicsQuality,
  effective: GraphicsQuality,
  step: number,
  deskMode: boolean,
): LightDetail {
  if (deskMode) return 0;
  if (setting === 'high') return lookForStep(step).light;
  return effective === 'low' ? 1 : effective === 'off' ? 0 : lookForStep(0).light;
}

export const FAST_FRAME_MS = 17.5;
export const RECOVER_WINDOW_MS = 20_000;
export const RECOVER_SLOW_MS = 22;
export const RECOVER_SLOW_SHARE = 0.1;
export const RETRY_BASE_MS = 45_000;
export const RETRY_MAX_MS = 10 * 60_000;
export const FAILED_CLIMB_MS = 30_000;

export interface StepMove {
  from: AutoStep;
  to: AutoStep;
  direction: 'down' | 'up';
  medianMs: number;
}

export class AutoQuality {
  step: AutoStep = 0;
  private readonly governor = new QualityGovernor();
  private frames: { at: number; ms: number }[] = [];
  private retryAt = 0;
  private backoff = RETRY_BASE_MS;
  private lastUpAt = Number.NEGATIVE_INFINITY;

  // forget the frames (the rate changed, the window was hidden). The step stays.
  reset(now = 0): void {
    this.governor.reset(now);
    this.frames = [];
  }

  clear(): void {
    this.step = 0;
    this.retryAt = 0;
    this.backoff = RETRY_BASE_MS;
    this.lastUpAt = Number.NEGATIVE_INFINITY;
    this.reset();
  }

  report(now: number, ms: number): StepMove | null {
    this.frames.push({ at: now, ms });
    while (this.frames.length > 0 && now - (this.frames[0]?.at ?? now) > RECOVER_WINDOW_MS) {
      this.frames.shift();
    }
    if (this.governor.report(now, ms)) {
      if (this.step >= MAX_AUTO_STEP) return null;
      const recent = this.frames.filter((f) => now - f.at <= SLOW_WINDOW_MS).map((f) => f.ms);
      const from = this.step;
      if (now - this.lastUpAt < FAILED_CLIMB_MS) this.backoff = Math.min(this.backoff * 2, RETRY_MAX_MS);
      this.step = (from + 1) as AutoStep;
      this.retryAt = now + this.backoff;
      this.reset(now);
      return { from, to: this.step, direction: 'down', medianMs: median(recent) };
    }
    if (this.step === 0 || now < this.retryAt) return null;
    const first = this.frames[0]?.at ?? now;
    if (now - first < RECOVER_WINDOW_MS * 0.95 || this.frames.length < 60) return null;
    const all = this.frames.map((f) => f.ms);
    const medianMs = median(all);
    const slowShare = all.filter((m) => m > RECOVER_SLOW_MS).length / all.length;
    if (medianMs > FAST_FRAME_MS || slowShare > RECOVER_SLOW_SHARE) return null;
    const from = this.step;
    this.step = (from - 1) as AutoStep;
    this.lastUpAt = now;
    this.retryAt = now + RETRY_BASE_MS / 3;
    this.reset(now);
    return { from, to: this.step, direction: 'up', medianMs };
  }
}
