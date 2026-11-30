import type { AnimState } from '@shared/character';
import { REACTION_SECONDS, type ReactionKind } from '@shared/animationReactions';
import { reactionAmount } from './reactionClips';

export const STEADY_STATES: readonly AnimState[] = [
  'idle',
  'sit',
  'type',
  'read',
  'think',
  'runCommand',
  'subagentSend',
];

export const isWaitingReaction = (kind: ReactionKind): boolean =>
  kind === 'footTap' || kind === 'watchCheck';

export interface ReactionStartContext {
  visible: boolean;
  reducedMotion: boolean;
  task: boolean;
  moving: boolean;
  entering: boolean;
  needsApproval: boolean;
  // The character shows an error or a block (the slump says it already).
  sad?: boolean;
  duringTask?: boolean;
}

export function mayStartReaction(kind: ReactionKind, c: ReactionStartContext): boolean {
  if (!c.visible || c.reducedMotion || c.moving || c.entering) return false;
  if (c.task && !c.duringTask) return false;
  if (c.needsApproval && !isWaitingReaction(kind)) return false;
  if (c.sad) return false;
  return true;
}

/** What is true about the actor on each frame of a reaction */
export interface ReactionFrame {
  animState: AnimState;
  moving: boolean;
  task: boolean;
  reducedMotion: boolean;
  visible: boolean;
  needsApproval: boolean;
  sad?: boolean;
}

export interface ReactionStep {
  // Still playing after this step.
  playing: boolean;
  // It ended on this step (time up, or cut).
  ended: boolean;
  footTap: number;
  watch: number;
}

const IDLE_STEP: ReactionStep = { playing: false, ended: false, footTap: 0, watch: 0 };

function sameMoment(started: AnimState | null, now: AnimState): boolean {
  return (
    started === null ||
    started === now ||
    (STEADY_STATES.includes(started) && STEADY_STATES.includes(now))
  );
}

export class ReactionPlayback {
  private current: {
    kind: ReactionKind;
    ref: string | null;
    t: number;
    seconds: number;
    state: AnimState | null;
    duringTask: boolean;
  } | null = null;

  get active(): boolean {
    return this.current !== null;
  }

  get kind(): ReactionKind | null {
    return this.current?.kind ?? null;
  }

  get ref(): string | null {
    return this.current?.ref ?? null;
  }

  get elapsed(): number {
    return this.current?.t ?? 0;
  }

  start(
    kind: ReactionKind,
    ref: string | null,
    seconds = REACTION_SECONDS[kind],
    duringTask = false,
  ): void {
    this.current = { kind, ref, t: 0, seconds, state: null, duringTask };
  }

  /** Stop at once; true when something was playing */
  cancel(): boolean {
    const was = this.current !== null;
    this.current = null;
    return was;
  }

  step(dt: number, f: ReactionFrame): ReactionStep {
    const r = this.current;
    if (!r) return IDLE_STEP;
    r.t += dt;
    r.state ??= f.animState; // the state it started in is the first one it sees
    const cut =
      f.moving ||
      (f.task && !r.duringTask) ||
      f.reducedMotion ||
      !f.visible ||
      (!r.duringTask && !sameMoment(r.state, f.animState)) ||
      f.sad ||
      (f.needsApproval && !isWaitingReaction(r.kind));
    if (cut || r.t >= r.seconds) {
      this.current = null;
      return { playing: false, ended: true, footTap: 0, watch: 0 };
    }
    const layer = r.ref === null;
    return {
      playing: true,
      ended: false,
      footTap: layer && r.kind === 'footTap' ? reactionAmount('footTap', r.t) : 0,
      watch: layer && r.kind === 'watchCheck' ? reactionAmount('watchCheck', r.t) : 0,
    };
  }
}
