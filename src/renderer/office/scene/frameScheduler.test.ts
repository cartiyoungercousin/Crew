import { describe, expect, it } from 'vitest';
import {
  ATTENDED_MS,
  CALM_QUIET_MS,
  DEEP_QUIET_MS,
  FPS_CALM,
  FPS_FULL,
  FPS_REDUCED,
  FPS_STEADY,
  FrameScheduler,
  LONG_QUIET_MS,
  decideFrame,
  frameMode,
  hasAmbientMotion,
  isAttended,
  isCalm,
  isLongQuiet,
  targetFps,
  type FrameConditions,
  type FrameMode,
} from './frameScheduler';

const base: FrameConditions = { hidden: false, blurred: false, attended: false, calm: false };

describe('frameMode', () => {
  it('is full for a focused, busy office', () => {
    expect(frameMode(base)).toBe('full');
  });
  it('stays full when the pointer is over a blurred but visible office (the owner is looking)', () => {
    expect(frameMode({ ...base, blurred: true, attended: true })).toBe('full');
  });
  it('drops to reduced only when the window is blurred and nobody is using it', () => {
    expect(frameMode({ ...base, blurred: true })).toBe('reduced');
  });
  it('is calm when nothing moves, even if blurred', () => {
    expect(frameMode({ ...base, calm: true })).toBe('calm');
    expect(frameMode({ ...base, calm: true, blurred: true })).toBe('calm');
  });
  it('hidden beats everything', () => {
    expect(frameMode({ hidden: true, blurred: true, attended: true, calm: true })).toBe('hidden');
  });
  it('is steady (30 fps) for a focused office left alone for a long while, never below that', () => {
    expect(frameMode({ ...base, longQuiet: true })).toBe('steady');
    expect(frameMode({ ...base, longQuiet: false })).toBe('full');
    // blurred and unattended is the (equally 30 fps) reduced mode; calm still wins over both
    expect(frameMode({ ...base, longQuiet: true, blurred: true })).toBe('reduced');
    expect(frameMode({ ...base, longQuiet: true, calm: true })).toBe('calm');
  });
  it('has no overlay input any more: a visible desk-mode strip no longer costs the office frames', () => {
    // Regression for the user's report (the strip is on by default and capped the office at 30 fps)
    expect(Object.keys(base)).not.toContain('overlayVisible');
    expect(frameMode(base)).toBe('full');
  });
});

describe('isAttended', () => {
  it('is true for ten seconds after the pointer moved over the office', () => {
    expect(isAttended(0)).toBe(true);
    expect(isAttended(ATTENDED_MS - 1)).toBe(true);
    expect(isAttended(ATTENDED_MS)).toBe(false);
    expect(isAttended(Infinity)).toBe(false);
  });
});

describe('targetFps', () => {
  it('maps modes to rates', () => {
    expect(targetFps('full')).toBe(FPS_FULL);
    expect(targetFps('steady')).toBe(FPS_STEADY);
    expect(targetFps('reduced')).toBe(FPS_REDUCED);
    expect(targetFps('calm')).toBe(FPS_CALM);
    expect(targetFps('hidden')).toBe(0);
  });
  it('keeps every rate above the calm one smooth (30 fps or more)', () => {
    for (const mode of ['full', 'steady', 'reduced'] as const)
      expect(targetFps(mode)).toBeGreaterThanOrEqual(30);
  });
});

/** Count renders over `seconds` on a display refreshing at `hz` */
function simulate(mode: FrameMode, hz: number, seconds: number): number {
  let last = Number.NEGATIVE_INFINITY;
  let renders = 0;
  const step = 1000 / hz;
  for (let t = 0; t < seconds * 1000; t += step) {
    const d = decideFrame(t, last, mode);
    last = d.last;
    if (d.render) renders++;
  }
  return renders;
}

describe('decideFrame', () => {
  it('renders every tick at 60 fps on a 60 Hz display', () => {
    expect(simulate('full', 60, 5)).toBeGreaterThanOrEqual(299);
  });
  it('holds each rate on fast displays (240 Hz and 144 Hz)', () => {
    expect(simulate('full', 240, 10) / 10).toBeGreaterThan(58);
    expect(simulate('full', 240, 10) / 10).toBeLessThanOrEqual(61);
    expect(simulate('reduced', 144, 10) / 10).toBeGreaterThan(28);
    expect(simulate('reduced', 144, 10) / 10).toBeLessThanOrEqual(31);
    expect(simulate('calm', 144, 10) / 10).toBeGreaterThanOrEqual(4.5);
    expect(simulate('calm', 144, 10) / 10).toBeLessThanOrEqual(5.5);
  });
  it('never renders when hidden', () => {
    expect(simulate('hidden', 60, 5)).toBe(0);
  });
  it('always renders the first frame, and the first after a long stall', () => {
    expect(decideFrame(5000, Number.NEGATIVE_INFINITY, 'calm').render).toBe(true);
    const stalled = decideFrame(60_000, 1000, 'full');
    expect(stalled).toEqual({ render: true, last: 60_000 });
  });
  it('skips a tick that comes too early', () => {
    expect(decideFrame(10, 0, 'full')).toEqual({ render: false, last: 0 });
  });
});

const idleOffice = { actorsActive: false, cameraMoving: false, ambientMotion: true };

describe('hasAmbientMotion', () => {
  it('is true for every office except one in reduced motion (breathing, the clock, the backdrop, walkers and gags all move)', () => {
    expect(hasAmbientMotion(false)).toBe(true);
    expect(hasAmbientMotion(true)).toBe(false);
  });
});

describe('isCalm', () => {
  const still = { ...idleOffice, ambientMotion: false, blurred: false, attended: false };

  it('a truly static office (reduced motion) needs no activity, no camera motion and 3 s without input', () => {
    const quiet = { ...still, msSinceInput: CALM_QUIET_MS };
    expect(isCalm(quiet)).toBe(true);
    expect(isCalm({ ...quiet, actorsActive: true })).toBe(false);
    expect(isCalm({ ...quiet, cameraMoving: true })).toBe(false);
    expect(isCalm({ ...quiet, msSinceInput: CALM_QUIET_MS - 1 })).toBe(false);
  });

  it('an office with ambient motion is never calm while it is focused or attended, however long it is left alone (the stutter the owner saw)', () => {
    for (const msSinceInput of [CALM_QUIET_MS, 10_000, LONG_QUIET_MS, DEEP_QUIET_MS * 10]) {
      expect(isCalm({ ...idleOffice, blurred: false, attended: false, msSinceInput })).toBe(false);
      expect(isCalm({ ...idleOffice, blurred: true, attended: true, msSinceInput })).toBe(false);
    }
  });

  it('a blurred, unattended office with ambient motion goes calm only after minutes without input', () => {
    const away = { ...idleOffice, blurred: true, attended: false };
    expect(isCalm({ ...away, msSinceInput: DEEP_QUIET_MS - 1 })).toBe(false);
    expect(isCalm({ ...away, msSinceInput: DEEP_QUIET_MS })).toBe(true);
    // ...and never while an agent works or the camera moves
    expect(isCalm({ ...away, msSinceInput: DEEP_QUIET_MS, actorsActive: true })).toBe(false);
    expect(isCalm({ ...away, msSinceInput: DEEP_QUIET_MS, cameraMoving: true })).toBe(false);
  });
});

describe('isLongQuiet', () => {
  it('needs nothing working, a still camera and LONG_QUIET_MS without input', () => {
    const quiet = { actorsActive: false, cameraMoving: false, msSinceInput: LONG_QUIET_MS };
    expect(isLongQuiet(quiet)).toBe(true);
    expect(isLongQuiet({ ...quiet, msSinceInput: LONG_QUIET_MS - 1 })).toBe(false);
    expect(isLongQuiet({ ...quiet, actorsActive: true })).toBe(false);
    expect(isLongQuiet({ ...quiet, cameraMoving: true })).toBe(false);
  });
});

describe('the rate the owner gets, minute by minute (the pure rules, as OfficeScene asks them)', () => {
  function modeFor(s: {
    focused: boolean;
    attended?: boolean;
    msSinceInput: number;
    working?: boolean;
    reducedMotion?: boolean;
  }): FrameMode {
    const quiet = {
      actorsActive: s.working ?? false,
      cameraMoving: false,
      msSinceInput: s.msSinceInput,
    };
    const calm = isCalm({
      ...quiet,
      ambientMotion: hasAmbientMotion(s.reducedMotion ?? false),
      blurred: !s.focused,
      attended: s.attended ?? false,
    });
    return frameMode({
      hidden: false,
      blurred: !s.focused,
      attended: s.attended ?? false,
      calm,
      longQuiet: isLongQuiet(quiet),
    });
  }

  it('a focused office stays at 60 fps after the mouse stops, and eases to a smooth 30 only after a long while', () => {
    expect(modeFor({ focused: true, msSinceInput: 0 })).toBe('full');
    expect(modeFor({ focused: true, msSinceInput: 3_000 })).toBe('full');
    expect(modeFor({ focused: true, msSinceInput: 30_000 })).toBe('full');
    expect(modeFor({ focused: true, msSinceInput: LONG_QUIET_MS })).toBe('steady');
    expect(modeFor({ focused: true, msSinceInput: 60 * 60_000 })).toBe('steady');
  });

  it('a focused office with agents at work stays at 60 fps however long the owner is still', () => {
    expect(modeFor({ focused: true, msSinceInput: 10 * 60_000, working: true })).toBe('full');
  });

  it('a blurred, unattended office runs at 30 fps, then rests at 5 only after minutes with nothing to watch', () => {
    expect(modeFor({ focused: false, msSinceInput: 3_000 })).toBe('reduced'); // was calm (5 fps)
    expect(modeFor({ focused: false, msSinceInput: 60_000 })).toBe('reduced');
    expect(modeFor({ focused: false, msSinceInput: DEEP_QUIET_MS })).toBe('calm');
    expect(modeFor({ focused: false, msSinceInput: DEEP_QUIET_MS, working: true })).toBe('reduced');
  });

  it('a blurred office with the pointer over it is looked at: full', () => {
    expect(modeFor({ focused: false, attended: true, msSinceInput: 5_000 })).toBe('full');
  });

  it('reduced motion keeps the calm rate for a still office after 3 s', () => {
    expect(modeFor({ focused: true, msSinceInput: 2_000, reducedMotion: true })).toBe('full');
    expect(modeFor({ focused: true, msSinceInput: 3_000, reducedMotion: true })).toBe('calm');
  });
});

describe('FrameScheduler', () => {
  it('follows the conditions and wakes on demand', () => {
    const s = new FrameScheduler();
    expect(s.tick(0, { ...base, calm: true })).toBe(true);
    expect(s.mode).toBe('calm');
    expect(s.tick(50, { ...base, calm: true })).toBe(false);
    s.wake();
    expect(s.tick(60, { ...base, calm: true })).toBe(true);
    expect(s.tick(70, { ...base, hidden: true })).toBe(false);
    expect(s.mode).toBe('hidden');
  });
});
