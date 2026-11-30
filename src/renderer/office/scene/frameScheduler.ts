// decides how often the office renders.

export type FrameMode = 'full' | 'steady' | 'reduced' | 'calm' | 'hidden';

export const FPS_FULL = 60;
export const FPS_STEADY = 30;
export const FPS_REDUCED = 30;
export const FPS_CALM = 5;
export const CALM_QUIET_MS = 3000;
export const LONG_QUIET_MS = 60_000;
export const DEEP_QUIET_MS = 120_000;
// A tick this much earlier than the target interval still counts (display jitter at 60 Hz).
const TOLERANCE_MS = 1.5;
const MAX_BEHIND_INTERVALS = 3;

export const ATTENDED_MS = 10_000;

export interface FrameConditions {
  // document.hidden: minimised, on another desktop, or fully covered by other windows.
  hidden: boolean;
  blurred: boolean;
  attended: boolean;
  calm: boolean;
  longQuiet?: boolean;
}

export function frameMode(c: FrameConditions): FrameMode {
  if (c.hidden) return 'hidden';
  if (c.calm) return 'calm';
  if (c.blurred && !c.attended) return 'reduced';
  if (c.longQuiet) return 'steady';
  return 'full';
}

export function isAttended(msSincePointer: number, windowMs = ATTENDED_MS): boolean {
  return msSincePointer < windowMs;
}

export function targetFps(mode: FrameMode): number {
  switch (mode) {
    case 'full':
      return FPS_FULL;
    case 'steady':
      return FPS_STEADY;
    case 'reduced':
      return FPS_REDUCED;
    case 'calm':
      return FPS_CALM;
    case 'hidden':
      return 0;
  }
}

export interface FrameDecision {
  render: boolean;
  last: number;
}

export function decideFrame(now: number, last: number, mode: FrameMode): FrameDecision {
  const fps = targetFps(mode);
  if (fps <= 0) return { render: false, last };
  const interval = 1000 / fps;
  const elapsed = now - last;
  if (elapsed < interval - TOLERANCE_MS) return { render: false, last };
  // carry the remainder so the average rate stays exact; drop it after a long stall
  const lag = Math.max(0, elapsed - interval);
  const next =
    !Number.isFinite(last) || lag > interval * MAX_BEHIND_INTERVALS
      ? now
      : now - Math.min(lag, interval);
  return { render: true, last: next };
}

export function hasAmbientMotion(reducedMotion: boolean): boolean {
  return !reducedMotion;
}

// What `isCalm` and `isLongQuiet` look at: how busy the office is and how long the user has left it
// alone
export interface QuietInputs {
  actorsActive: boolean;
  cameraMoving: boolean;
  // milliseconds since the last pointer / keyboard / wheel input (or the last time an agent was
  // busy)
  msSinceInput: number;
}

export function isCalm(
  c: QuietInputs & { ambientMotion: boolean; blurred: boolean; attended: boolean },
  quietMs = CALM_QUIET_MS,
  deepMs = DEEP_QUIET_MS,
): boolean {
  if (c.actorsActive || c.cameraMoving) return false;
  if (!c.ambientMotion) return c.msSinceInput >= quietMs;
  return c.blurred && !c.attended && c.msSinceInput >= deepMs;
}

export function isLongQuiet(c: QuietInputs, longMs = LONG_QUIET_MS): boolean {
  return !c.actorsActive && !c.cameraMoving && c.msSinceInput >= longMs;
}

/** Small stateful wrapper used by the scene's tick */
export class FrameScheduler {
  private last = Number.NEGATIVE_INFINITY;
  mode: FrameMode = 'full';

  tick(now: number, conditions: FrameConditions): boolean {
    this.mode = frameMode(conditions);
    const d = decideFrame(now, this.last, this.mode);
    this.last = d.last;
    return d.render;
  }

  /** Render the next tick regardless of the mode (input arrived, an agent event came in) */
  wake(): void {
    this.last = Number.NEGATIVE_INFINITY;
  }
}
