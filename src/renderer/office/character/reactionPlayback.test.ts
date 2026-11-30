import { describe, expect, it } from 'vitest';
import { REACTION_KINDS, REACTION_SECONDS } from '@shared/animationReactions';
import {
  ReactionPlayback,
  isWaitingReaction,
  mayStartReaction,
  type ReactionFrame,
  type ReactionStartContext,
} from './reactionPlayback';

const OK: ReactionStartContext = {
  visible: true,
  reducedMotion: false,
  task: false,
  moving: false,
  entering: false,
  needsApproval: false,
};
const FRAME: ReactionFrame = {
  animState: 'type',
  moving: false,
  task: false,
  reducedMotion: false,
  visible: true,
  needsApproval: false,
};

describe('mayStartReaction: it plays on a character that is sitting or standing still, and nothing else', () => {
  it('starts for a visible, still character', () => {
    for (const kind of REACTION_KINDS) {
      // (the waiting pair is for a wait, which the gate in the shared module checks; here only the
      // actor's own rules)
      expect(mayStartReaction(kind, OK) || kind === 'footTap' || kind === 'watchCheck').toBe(true);
    }
    expect(mayStartReaction('footTap', OK)).toBe(true);
  });

  it('never starts while walking, entering, hidden, or with reduced motion', () => {
    for (const kind of REACTION_KINDS) {
      expect(mayStartReaction(kind, { ...OK, moving: true }), kind).toBe(false);
      expect(mayStartReaction(kind, { ...OK, entering: true }), kind).toBe(false);
      expect(mayStartReaction(kind, { ...OK, visible: false }), kind).toBe(false);
      expect(mayStartReaction(kind, { ...OK, reducedMotion: true }), kind).toBe(false);
    }
  });

  it('never starts on a handoff task, except the hand-over itself asking for its high-five', () => {
    for (const kind of REACTION_KINDS) {
      expect(mayStartReaction(kind, { ...OK, task: true }), kind).toBe(false);
    }
    expect(mayStartReaction('highFive', { ...OK, task: true, duringTask: true })).toBe(true);
  });

  it('while an approval is needed only the waiting pair starts', () => {
    for (const kind of REACTION_KINDS) {
      expect(mayStartReaction(kind, { ...OK, needsApproval: true }), kind).toBe(
        isWaitingReaction(kind),
      );
    }
  });
});

describe('ReactionPlayback', () => {
  it('plays for its length, then reports the end once', () => {
    const p = new ReactionPlayback();
    p.start('facepalm', 'proc:react.facepalm');
    expect(p.active).toBe(true);
    expect(p.ref).toBe('proc:react.facepalm');
    let t = 0;
    let ended = 0;
    let steps = 0;
    while (p.active && steps++ < 1000) {
      const s = p.step(1 / 30, FRAME);
      t += 1 / 30;
      if (s.ended) ended++;
    }
    expect(ended).toBe(1);
    expect(t).toBeGreaterThanOrEqual(REACTION_SECONDS.facepalm);
    expect(t).toBeLessThan(REACTION_SECONDS.facepalm + 0.1);
    expect(p.step(1 / 30, FRAME)).toMatchObject({ playing: false, ended: false });
    expect(p.ref).toBeNull();
  });

  it('is cut at once by walking, a task, reduced motion, going off stage or a change of animation state', () => {
    const cuts: Partial<ReactionFrame>[] = [
      { moving: true },
      { task: true },
      { reducedMotion: true },
      { visible: false },
      { animState: 'celebrate' },
      { needsApproval: true },
    ];
    for (const cut of cuts) {
      const p = new ReactionPlayback();
      p.start('fistPump', 'proc:react.fistPump');
      expect(p.step(0.1, FRAME).playing).toBe(true);
      const s = p.step(0.1, { ...FRAME, ...cut });
      expect(s, JSON.stringify(cut)).toMatchObject({ playing: false, ended: true });
      expect(p.active).toBe(false);
    }
  });

  it('the high-five survives its own task, the waiting pair survives needs-approval, and nothing else does', () => {
    const hf = new ReactionPlayback();
    hf.start('highFive', 'proc:react.highFive', 1.2, true);
    expect(hf.step(0.1, { ...FRAME, task: true }).playing).toBe(true);
    const tap = new ReactionPlayback();
    tap.start('footTap', null);
    expect(tap.step(0.1, { ...FRAME, needsApproval: true, animState: 'type' }).playing).toBe(true);
  });

  it('the first frame fixes the state it started in; the steady desk states may follow one another under it, a different moment ends it', () => {
    const p = new ReactionPlayback();
    p.start('headShake', 'proc:react.headShake');
    expect(p.step(0.05, { ...FRAME, animState: 'idle' }).playing).toBe(true);
    // a test result lands while a command runs, and the next moment the agent is thinking again: no
    // cut
    for (const state of ['runCommand', 'think', 'type', 'read', 'idle'] as const) {
      expect(p.step(0.05, { ...FRAME, animState: state }).playing, state).toBe(true);
    }
    expect(p.step(0.05, { ...FRAME, animState: 'slump' }).ended).toBe(true);
    const q = new ReactionPlayback();
    q.start('fistPump', 'proc:react.fistPump');
    q.step(0.05, { ...FRAME, animState: 'type' });
    expect(q.step(0.05, { ...FRAME, animState: 'needsApproval' }).ended).toBe(true);
    // a reaction that began in a non-steady state keeps to that exact state
    const w = new ReactionPlayback();
    w.start('footTap', null);
    w.step(0.05, { ...FRAME, animState: 'needsApproval' });
    expect(w.step(0.05, { ...FRAME, animState: 'needsApproval' }).playing).toBe(true);
    expect(w.step(0.05, { ...FRAME, animState: 'type' }).ended).toBe(true);
  });

  it('the hand-over high-five ignores state changes (the hand-over owns its length)', () => {
    const p = new ReactionPlayback();
    p.start('highFive', 'proc:react.highFive', 1.2, true);
    p.step(0.05, { ...FRAME, task: true, animState: 'carry' });
    expect(p.step(0.05, { ...FRAME, task: true, animState: 'idle' }).playing).toBe(true);
    expect(p.step(0.05, { ...FRAME, task: true, animState: 'celebrate' }).playing).toBe(true);
  });

  it('is cut the moment the character starts to show an error or a block, even mid-task', () => {
    for (const duringTask of [false, true]) {
      const p = new ReactionPlayback();
      p.start('headShake', 'proc:react.headShake', 1.6, duringTask);
      expect(p.step(0.05, { ...FRAME, task: duringTask }).playing).toBe(true);
      expect(p.step(0.05, { ...FRAME, task: duringTask, sad: true }).ended).toBe(true);
    }
  });

  it('never starts on a character that shows an error or a block (the slump already says it)', () => {
    for (const kind of REACTION_KINDS) {
      expect(mayStartReaction(kind, { ...OK, sad: true }), kind).toBe(false);
    }
  });

  it('the foot tap and the watch check drive layers, not a clip', () => {
    const tap = new ReactionPlayback();
    tap.start('footTap', null);
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      const s = tap.step(1 / 30, FRAME);
      expect(s.watch).toBe(0);
      peak = Math.max(peak, s.footTap);
    }
    expect(peak).toBeGreaterThan(0.95);
    expect(tap.ref).toBeNull();
    const watch = new ReactionPlayback();
    watch.start('watchCheck', null);
    const s = watch.step(REACTION_SECONDS.watchCheck / 2, FRAME);
    expect(s.footTap).toBe(0);
    expect(s.watch).toBeGreaterThan(0.95);
  });

  it('a clip reaction reports no layer weight', () => {
    const p = new ReactionPlayback();
    p.start('phew', 'proc:react.phew');
    const s = p.step(0.5, FRAME);
    expect(s.footTap).toBe(0);
    expect(s.watch).toBe(0);
  });

  it('cancel stops it and says whether anything was playing', () => {
    const p = new ReactionPlayback();
    expect(p.cancel()).toBe(false);
    p.start('phew', 'proc:react.phew');
    expect(p.cancel()).toBe(true);
    expect(p.active).toBe(false);
  });
});
