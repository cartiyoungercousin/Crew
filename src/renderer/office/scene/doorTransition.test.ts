import { describe, expect, it } from 'vitest';
import {
  ARRIVE_MS,
  LEAVE_MS,
  beginTransition,
  frameOf,
  idleTransition,
  isIdle,
  leavingTimeForCover,
  stepTransition,
  type TransitionState,
} from './doorTransition';

// Run a state forward in `step` ms slices until it is idle (or a safety limit), collecting what
// happened
function run(start: TransitionState, step = 16, limit = 5000) {
  let state = start;
  let elapsed = 0;
  const swaps: { at: number; to: string | null }[] = [];
  let doneAt: number | null = null;
  const covers: number[] = [];
  while (!isIdle(state) && elapsed < limit) {
    const r = stepTransition(state, step);
    elapsed += step;
    state = r.state;
    if (r.swap) swaps.push({ at: elapsed, to: r.swapTo });
    if (r.done) doneAt = elapsed;
    covers.push(frameOf(state).cover);
  }
  return { state, elapsed, swaps, doneAt, covers };
}

describe('the trip through a door', () => {
  it('is about half a second (400 to 600 ms) and swaps exactly once, with the screen covered', () => {
    expect(LEAVE_MS + ARRIVE_MS).toBeGreaterThanOrEqual(400);
    expect(LEAVE_MS + ARRIVE_MS).toBeLessThanOrEqual(600);
    const start = beginTransition(idleTransition(), 'b', 'right');
    expect(start).toEqual({ phase: 'leaving', target: 'b', side: 'right', t: 0 });
    const r = run(start);
    expect(r.swaps).toHaveLength(1);
    expect(r.swaps[0]?.to).toBe('b');
    expect(r.doneAt).not.toBeNull();
    // at 60 fps the whole trip is within the 400 to 600 ms the request asks for
    expect(r.doneAt as number).toBeGreaterThanOrEqual(400);
    expect(r.doneAt as number).toBeLessThanOrEqual(600);
    expect(isIdle(r.state)).toBe(true);
  });

  it('closes the iris to 1 at the swap and opens it again to 0, never going backwards on the way', () => {
    const r = run(beginTransition(idleTransition(), 'b', 'left'), 8);
    const swapStep = Math.round((r.swaps[0] as { at: number }).at / 8);
    const before = r.covers.slice(0, swapStep);
    const after = r.covers.slice(swapStep);
    for (let i = 1; i < before.length; i++)
      expect(before[i] as number).toBeGreaterThanOrEqual(before[i - 1] as number);
    for (let i = 1; i < after.length; i++)
      expect(after[i] as number).toBeLessThanOrEqual(after[i - 1] as number);
    // fully covered when the room is swapped (the frame right after it still shows nearly
    // everything covered)
    expect(after[0] as number).toBeGreaterThan(0.9);
    expect(before[before.length - 1] as number).toBeGreaterThan(0.9);
    expect(r.covers[r.covers.length - 1]).toBe(0);
  });

  it('opens the door while leaving and shuts it again behind while arriving', () => {
    const leaving = (t: number) => frameOf({ phase: 'leaving', target: 'b', side: 'right', t });
    const arriving = (t: number) => frameOf({ phase: 'arriving', target: 'b', side: 'right', t });
    expect(leaving(0).doorOpen).toBe(0);
    expect(leaving(0.6).doorOpen).toBeCloseTo(1, 1);
    expect(leaving(1).doorOpen).toBe(1);
    expect(arriving(0).doorOpen).toBe(1);
    expect(arriving(1).doorOpen).toBe(0);
    for (let t = 0.05; t <= 1; t += 0.05) {
      expect(leaving(t).doorOpen).toBeGreaterThanOrEqual(leaving(t - 0.05).doorOpen);
      expect(arriving(t).doorOpen).toBeLessThanOrEqual(arriving(t - 0.05).doorOpen);
    }
  });

  it('moves the camera from 0 to 1 over each phase, easing in and out going and out coming', () => {
    const leaving = (t: number) => frameOf({ phase: 'leaving', target: 'b', side: 'right', t });
    const arriving = (t: number) => frameOf({ phase: 'arriving', target: 'b', side: 'right', t });
    expect(leaving(0).camera).toBe(0);
    expect(leaving(1).camera).toBe(1);
    expect(leaving(0.5).camera).toBeCloseTo(0.5, 5);
    expect(arriving(0).camera).toBe(0);
    expect(arriving(1).camera).toBe(1);
    // the arrival is fastest at the start (it pulls back out of the doorway), the departure slow at
    // the start
    expect(arriving(0.2).camera).toBeGreaterThan(0.4);
    expect(leaving(0.2).camera).toBeLessThan(0.1);
  });

  it('shows the plain room when idle', () => {
    expect(frameOf(idleTransition())).toEqual({ cover: 0, doorOpen: 0, camera: 1 });
    expect(stepTransition(idleTransition(), 16)).toEqual({
      state: idleTransition(),
      swap: false,
      swapTo: null,
      done: false,
    });
  });

  it('survives a long hitch: a 300 ms frame swaps once and still finishes', () => {
    const r = run(beginTransition(idleTransition(), 'b', 'right'), 300);
    expect(r.swaps).toHaveLength(1);
    expect(isIdle(r.state)).toBe(true);
    // and one enormous step goes through the swap into the arriving phase, not past the end
    const big = stepTransition(beginTransition(idleTransition(), 'b', 'right'), 100000);
    expect(big.swap).toBe(true);
    expect(big.state.phase).toBe('arriving');
    expect(big.state.t).toBeLessThan(1);
  });

  it('ignores a negative step', () => {
    const start = beginTransition(idleTransition(), 'b', 'right');
    expect(stepTransition(start, -50).state.t).toBe(0);
  });
});

describe('interrupting a trip', () => {
  it('only changes the target while leaving: one trip, one swap, to the newest room', () => {
    let state = beginTransition(idleTransition(), 'b', 'right');
    state = stepTransition(state, 100).state;
    const t = state.t;
    state = beginTransition(state, 'c', 'right');
    expect(state.phase).toBe('leaving');
    expect(state.target).toBe('c');
    expect(state.t).toBe(t);
    const r = run(state);
    expect(r.swaps).toHaveLength(1);
    expect(r.swaps[0]?.to).toBe('c');
  });

  it('turns an arrival back into a departure at the same iris cover: the screen never jumps', () => {
    let state = beginTransition(idleTransition(), 'b', 'right');
    for (let i = 0; i < 100 && state.phase !== 'arriving'; i++)
      state = stepTransition(state, 16).state;
    state = stepTransition(state, 60).state;
    expect(state.phase).toBe('arriving');
    const before = frameOf(state).cover;
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThan(1);
    const again = beginTransition(state, 'a', 'left');
    expect(again.phase).toBe('leaving');
    expect(again.target).toBe('a');
    expect(again.side).toBe('left');
    expect(frameOf(again).cover).toBeCloseTo(before, 3);
    const r = run(again);
    expect(r.swaps).toHaveLength(1);
    expect(r.swaps[0]?.to).toBe('a');
    expect(isIdle(r.state)).toBe(true);
  });

  it('finds the leaving time for any cover, and stays inside the phase', () => {
    expect(leavingTimeForCover(0)).toBe(0);
    expect(leavingTimeForCover(1)).toBe(1);
    expect(leavingTimeForCover(-1)).toBe(0);
    for (const c of [0.05, 0.25, 0.5, 0.75, 0.95]) {
      const t = leavingTimeForCover(c);
      expect(t).toBeGreaterThan(0);
      expect(t).toBeLessThan(1);
      expect(frameOf({ phase: 'leaving', target: 'x', side: 'left', t }).cover).toBeCloseTo(c, 3);
    }
  });

  it('arriving then idle: a request after the trip ended starts a fresh one', () => {
    const r = run(beginTransition(idleTransition(), 'b', 'right'));
    expect(isIdle(r.state)).toBe(true);
    const next = beginTransition(r.state, 'a', 'left');
    expect(next).toEqual({ phase: 'leaving', target: 'a', side: 'left', t: 0 });
  });
});

describe('reduced motion', () => {
  it('swaps and ends on the first step, with no iris at any point', () => {
    const start = beginTransition(idleTransition(), 'b', 'right');
    const step = stepTransition(start, 16, true);
    expect(step.swap).toBe(true);
    expect(step.swapTo).toBe('b');
    expect(step.done).toBe(true);
    expect(isIdle(step.state)).toBe(true);
    expect(frameOf(step.state).cover).toBe(0);
  });

  it('does not swap twice if the trip was already past the swap', () => {
    let state = beginTransition(idleTransition(), 'b', 'right');
    state = stepTransition(state, LEAVE_MS + 10).state;
    expect(state.phase).toBe('arriving');
    const step = stepTransition(state, 16, true);
    expect(step.swap).toBe(false);
    expect(step.done).toBe(true);
    expect(isIdle(step.state)).toBe(true);
  });

  it('the trip lasts as long as ARRIVE_MS after the swap, no more', () => {
    let state = beginTransition(idleTransition(), 'b', 'right');
    state = stepTransition(state, LEAVE_MS).state;
    expect(state.phase).toBe('arriving');
    const r = stepTransition(state, ARRIVE_MS + 1);
    expect(r.done).toBe(true);
  });
});

describe('holding the iris closed while the new room gets ready', () => {
  const afterSwap = (): TransitionState => {
    const r = stepTransition(beginTransition(idleTransition(), 'b', 'right'), LEAVE_MS + 8);
    expect(r.swap).toBe(true);
    return r.state;
  };

  it('keeps the screen covered at the start of the arriving phase for as long as the hold lasts', () => {
    let state = afterSwap();
    expect(state.phase).toBe('arriving');
    const t = state.t;
    for (let i = 0; i < 100; i++) state = stepTransition(state, 16, false, true).state;
    expect(state.phase).toBe('arriving');
    expect(state.t).toBe(t);
    expect(frameOf(state).cover).toBeGreaterThan(0.99);
    expect(frameOf(state).doorOpen).toBeGreaterThan(0.99);
    // letting go: the arrival plays out in full from where it was
    const r = run(state);
    expect(isIdle(r.state)).toBe(true);
    expect(r.doneAt as number).toBeGreaterThan(ARRIVE_MS - 40);
    expect(r.doneAt as number).toBeLessThan(ARRIVE_MS + 40);
  });

  it('never stops an arrival that is already under way, nor a trip that is leaving, nor the swap', () => {
    let state = afterSwap();
    state = stepTransition(state, 80).state;
    const t = state.t;
    expect(t).toBeGreaterThan(0.1);
    expect(stepTransition(state, 16, false, true).state.t).toBeGreaterThan(t);
    // leaving: a hold does nothing (the room that is swapped in has not been built yet)
    const leaving = beginTransition(idleTransition(), 'b', 'right');
    const next = stepTransition(leaving, 100, false, true);
    expect(next.state.t).toBeGreaterThan(0);
    const swapped = stepTransition(leaving, LEAVE_MS + 5, false, true);
    expect(swapped.swap).toBe(true);
  });

  it('a hold changes nothing for reduced motion: it is a swap and an end at once', () => {
    const step = stepTransition(beginTransition(idleTransition(), 'b', 'right'), 16, true, true);
    expect(step.swap).toBe(true);
    expect(step.done).toBe(true);
  });

  it('carries so little of a long frame over the swap that a hold always catches the start of the arrival', () => {
    for (const ms of [0, 1, 16, 50, 400, 5000]) {
      const r = stepTransition(beginTransition(idleTransition(), 'b', 'right'), LEAVE_MS + ms);
      expect(r.swap).toBe(true);
      expect(r.state.t).toBeLessThan(0.03);
      expect(stepTransition(r.state, 16, false, true).state.t).toBe(r.state.t);
    }
  });
});
