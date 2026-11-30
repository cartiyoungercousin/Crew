import type { DoorSide } from '@shared/roomRow';

export type TransitionPhase = 'idle' | 'leaving' | 'arriving';

// How long each half of the trip takes.
export const LEAVE_MS = 260;
export const ARRIVE_MS = 300;

export interface TransitionState {
  phase: TransitionPhase;
  target: string | null;
  /** The door that was used to leave (null when idle) */
  side: DoorSide | null;
  /** How far through the current phase, 0 to 1 */
  t: number;
}

export interface TransitionFrame {
  cover: number;
  doorOpen: number;
  camera: number;
}

export const idleTransition = (): TransitionState => ({
  phase: 'idle',
  target: null,
  side: null,
  t: 0,
});

export const isIdle = (state: TransitionState): boolean => state.phase === 'idle';

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (v: number): number => {
  const k = clamp01(v);
  return k * k * (3 - 2 * k);
};
const easeInOut = (v: number): number => {
  const k = clamp01(v);
  return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
};
const easeOut = (v: number): number => 1 - (1 - clamp01(v)) ** 3;

const COVER_FROM = 0.35;
const UNCOVER_BY = 0.7;
const HOLD_BELOW = 0.03;

export function frameOf(state: TransitionState): TransitionFrame {
  if (state.phase === 'leaving') {
    return {
      cover: smooth((state.t - COVER_FROM) / (1 - COVER_FROM)),
      doorOpen: smooth(state.t / 0.55),
      camera: easeInOut(state.t),
    };
  }
  if (state.phase === 'arriving') {
    return {
      cover: 1 - smooth(state.t / UNCOVER_BY),
      doorOpen: 1 - smooth((state.t - 0.25) / 0.75),
      camera: easeOut(state.t),
    };
  }
  return { cover: 0, doorOpen: 0, camera: 1 };
}

export function beginTransition(
  state: TransitionState,
  target: string,
  side: DoorSide,
): TransitionState {
  if (state.phase === 'idle') return { phase: 'leaving', target, side, t: 0 };
  if (state.phase === 'leaving') return { ...state, target, side: state.side ?? side };
  // arriving: back to leaving at the point whose cover equals the cover now
  const cover = frameOf(state).cover;
  return { phase: 'leaving', target, side, t: leavingTimeForCover(cover) };
}

export function leavingTimeForCover(cover: number): number {
  if (cover <= 0) return 0;
  if (cover >= 1) return 1;
  let lo = COVER_FROM;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (smooth((mid - COVER_FROM) / (1 - COVER_FROM)) < cover) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface StepResult {
  state: TransitionState;
  // True on the one step where the office must swap to `state.target`'s room (the screen is
  // covered).
  swap: boolean;
  swapTo: string | null;
  // True on the step where the trip ends.
  done: boolean;
}

export function stepTransition(
  state: TransitionState,
  dtMs: number,
  reduced = false,
  hold = false,
): StepResult {
  if (state.phase === 'idle') return { state, swap: false, swapTo: null, done: false };
  if (reduced) {
    const swap = state.phase === 'leaving';
    return { state: idleTransition(), swap, swapTo: swap ? state.target : null, done: true };
  }
  if (hold && state.phase === 'arriving' && state.t < HOLD_BELOW)
    return { state, swap: false, swapTo: null, done: false };
  const dt = Math.max(0, dtMs);
  if (state.phase === 'leaving') {
    const t = state.t + dt / LEAVE_MS;
    if (t < 1) return { state: { ...state, t }, swap: false, swapTo: null, done: false };
    // the swap happens here
    const carry = ((t - 1) * LEAVE_MS) / ARRIVE_MS;
    return {
      state: { ...state, phase: 'arriving', t: Math.min(HOLD_BELOW / 2, carry) },
      swap: true,
      swapTo: state.target,
      done: false,
    };
  }
  const t = state.t + dt / ARRIVE_MS;
  if (t < 1) return { state: { ...state, t }, swap: false, swapTo: null, done: false };
  return { state: idleTransition(), swap: false, swapTo: null, done: true };
}
