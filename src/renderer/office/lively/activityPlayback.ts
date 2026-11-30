import type { AnimState } from '@shared/character';
import type { SharedPlace } from '../scene/spots';
import type { ActivityId, GazeKind, Step } from './activityCatalog';

export const STEADY_STATES: readonly AnimState[] = [
  'idle',
  'sit',
  'type',
  'read',
  'think',
  'runCommand',
  'subagentSend',
];

/** A trip that has not arrived after this many seconds gives up and goes home */
export const OUT_TIMEOUT_S = 24;
export const BACK_TIMEOUT_S = 28;
export const STALL_S = 3;

export type RunPhase = 'out' | 'do' | 'back';

export interface RunSpec {
  activity: ActivityId;
  kind: 'desk' | 'trip';
  // The beats this character plays (a chat's listener starts with the listening one).
  steps: readonly Step[];
  // Trips: where.
  place: SharedPlace | null;
  gaze: GazeKind | null;
  partnerId?: string;
}

export interface StartContext {
  visible: boolean;
  reducedMotion: boolean;
  /** The director's switch: false in Focus mode, while nobody watches the office, and so on */
  enabled: boolean;
  task: boolean;
  moving: boolean;
  /** Walking in from the door (or about to) */
  entering: boolean;
  /** The character shows the needs-the-user state */
  needsApproval: boolean;
  sad: boolean;
  busy: boolean;
  // On its own chair.
  seated: boolean;
  realPlaceIsDesk: boolean;
}

export function mayStartActivity(kind: 'desk' | 'trip', c: StartContext): boolean {
  if (!c.visible || c.reducedMotion || !c.enabled || c.task || c.moving || c.entering) return false;
  if (c.needsApproval || c.sad || c.busy) return false;
  if (!c.seated || !c.realPlaceIsDesk) return false;
  void kind;
  return true;
}

export interface RunFrame {
  animState: AnimState;
  moving: boolean;
  task: boolean;
  reducedMotion: boolean;
  enabled: boolean;
  visible: boolean;
  needsApproval: boolean;
  sad: boolean;
  // On its chair again (the trip's end).
  seated: boolean;
  atPlace: boolean;
  realPlaceIsDesk: boolean;
}

export interface RunStep {
  active: boolean;
  // It ended on this step (done or cut).
  ended: boolean;
  cut: boolean;
  // The character was handed to somebody else (a task, a real place): do not walk it home.
  released: boolean;
  phase: RunPhase | null;
  ref: string | null;
  // The shared place the character should be at (a trip on its way out or there), or null (the
  // desk).
  place: SharedPlace | null;
  hurry: boolean;
  elapsed: number;
  stepIndex: number;
  gaze: GazeKind | null;
}

const IDLE: RunStep = {
  active: false,
  ended: false,
  cut: false,
  released: false,
  phase: null,
  ref: null,
  place: null,
  hurry: false,
  elapsed: 0,
  stepIndex: 0,
  gaze: null,
};

function sameMoment(started: AnimState | null, now: AnimState): boolean {
  return (
    started === null ||
    started === now ||
    (STEADY_STATES.includes(started) && STEADY_STATES.includes(now))
  );
}

export function totalSeconds(steps: readonly Step[]): number {
  let t = 0;
  for (const s of steps) t += s.seconds;
  return t;
}

export class ActivityPlayback {
  private run: {
    spec: RunSpec;
    phase: RunPhase;
    t: number;
    started: AnimState | null;
    hurry: boolean;
    stall: number;
    cut: boolean;
  } | null = null;

  get active(): boolean {
    return this.run !== null;
  }

  get spec(): RunSpec | null {
    return this.run?.spec ?? null;
  }

  get phase(): RunPhase | null {
    return this.run?.phase ?? null;
  }

  get activity(): ActivityId | null {
    return this.run?.spec.activity ?? null;
  }

  get kind(): 'desk' | 'trip' | null {
    return this.run?.spec.kind ?? null;
  }

  get tripping(): boolean {
    return this.run?.spec.kind === 'trip';
  }

  start(spec: RunSpec): void {
    this.run = {
      spec,
      phase: spec.kind === 'trip' ? 'out' : 'do',
      t: 0,
      started: null,
      hurry: false,
      stall: 0,
      cut: false,
    };
  }

  // drop the run at once, whatever it was doing (a handoff, a rebuilt room): the caller puts the
  // character right.
  cancel(): boolean {
    const was = this.run !== null;
    this.run = null;
    return was;
  }

  endSoon(): void {
    const r = this.run;
    if (!r || r.phase === 'back') return;
    if (r.spec.kind === 'trip') {
      r.phase = 'back';
      r.t = 0;
      r.cut = true;
    } else this.run = null;
  }

  step(dt: number, f: RunFrame): RunStep {
    const r = this.run;
    if (!r) return IDLE;
    r.t += dt;
    r.started ??= f.animState;
    const spec = r.spec;
    const end = (cut: boolean, released = false): RunStep => {
      this.run = null;
      return { ...IDLE, ended: true, cut, released };
    };

    // something else owns the character now: end without walking it anywhere
    if (f.task || !f.visible) return end(true, true);
    // the agent's own state sends it somewhere real (a plan at the whiteboard, a search at the
    // globe): that wins
    if (spec.kind === 'trip' ? !f.realPlaceIsDesk : false) return end(true, true);

    if (spec.kind === 'desk') {
      const cut =
        f.moving ||
        !f.seated ||
        f.reducedMotion ||
        !f.enabled ||
        f.needsApproval ||
        f.sad ||
        !f.realPlaceIsDesk ||
        !sameMoment(r.started, f.animState);
      if (cut) return end(true);
      const total = totalSeconds(spec.steps);
      if (r.t >= total) return end(false);
      const { index } = beatAt(spec.steps, r.t);
      return {
        active: true,
        ended: false,
        cut: false,
        released: false,
        phase: 'do',
        ref: spec.steps[index]?.ref ?? null,
        place: null,
        hurry: false,
        elapsed: r.t,
        stepIndex: index,
        gaze: spec.gaze,
      };
    }

    if (r.phase !== 'back') {
      if (f.needsApproval || f.sad) {
        r.phase = 'back';
        r.t = 0;
        r.hurry = true;
        r.cut = true;
      } else if (f.reducedMotion || !f.enabled) {
        r.phase = 'back';
        r.t = 0;
        r.cut = true;
      }
    } else if (f.needsApproval || f.sad) {
      r.hurry = true; // already on the way back: it hurries
    }

    if (r.phase === 'out') {
      if (f.atPlace) {
        r.phase = 'do';
        r.t = 0;
        r.stall = 0;
      } else {
        r.stall = !f.moving && r.t > 1 ? r.stall + dt : 0;
        if (r.t > OUT_TIMEOUT_S || r.stall > STALL_S) {
          r.phase = 'back';
          r.t = 0;
          r.cut = true;
        }
      }
    } else if (r.phase === 'do') {
      if (r.t >= totalSeconds(spec.steps)) {
        r.phase = 'back';
        r.t = 0;
      }
    }

    if (r.phase === 'back') {
      // home: seated again on its chair, with the agent's own state asking for the desk
      if ((f.seated && !f.moving && r.t > 0.2) || r.t > BACK_TIMEOUT_S) return end(r.cut);
    }

    const doing = r.phase === 'do';
    const beat = doing ? beatAt(spec.steps, r.t) : { index: 0 };
    return {
      active: true,
      ended: false,
      cut: false,
      released: false,
      phase: r.phase,
      ref: doing ? (spec.steps[beat.index]?.ref ?? null) : null,
      place: r.phase === 'back' ? null : spec.place,
      hurry: r.hurry,
      elapsed: doing ? r.t : 0,
      stepIndex: beat.index,
      gaze: null,
    };
  }
}

/** Which beat is playing `t` seconds in (the last one holds past its end) */
export function beatAt(steps: readonly Step[], t: number): { index: number; into: number } {
  let from = 0;
  for (let i = 0; i < steps.length; i++) {
    const to = from + (steps[i]?.seconds ?? 0);
    if (t < to) return { index: i, into: t - from };
    from = to;
  }
  return { index: Math.max(0, steps.length - 1), into: 0 };
}
