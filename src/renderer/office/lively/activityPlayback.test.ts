import { describe, expect, it } from 'vitest';
import type { AnimState } from '@shared/character';
import {
  ActivityPlayback,
  BACK_TIMEOUT_S,
  OUT_TIMEOUT_S,
  STALL_S,
  beatAt,
  mayStartActivity,
  totalSeconds,
  type RunFrame,
  type RunSpec,
  type StartContext,
} from './activityPlayback';

const deskSpec = (over: Partial<RunSpec> = {}): RunSpec => ({
  activity: 'sip',
  kind: 'desk',
  steps: [{ ref: 'proc:idle.sip', seconds: 4 }],
  place: null,
  gaze: null,
  ...over,
});
const tripSpec = (over: Partial<RunSpec> = {}): RunSpec => ({
  activity: 'coffee',
  kind: 'trip',
  steps: [
    { ref: 'proc:act.pour', seconds: 3 },
    { ref: 'proc:idle.sip', seconds: 4 },
  ],
  place: 'coffee',
  gaze: null,
  ...over,
});

const frame = (over: Partial<RunFrame> = {}): RunFrame => ({
  animState: 'type',
  moving: false,
  task: false,
  reducedMotion: false,
  enabled: true,
  visible: true,
  needsApproval: false,
  sad: false,
  seated: true,
  atPlace: false,
  realPlaceIsDesk: true,
  ...over,
});

const ctx = (over: Partial<StartContext> = {}): StartContext => ({
  visible: true,
  reducedMotion: false,
  enabled: true,
  task: false,
  moving: false,
  entering: false,
  needsApproval: false,
  sad: false,
  busy: false,
  seated: true,
  realPlaceIsDesk: true,
  ...over,
});

describe('mayStartActivity: only a character at its desk that is free and well', () => {
  it('starts for a seated, visible, free character', () => {
    expect(mayStartActivity('desk', ctx())).toBe(true);
    expect(mayStartActivity('trip', ctx())).toBe(true);
  });

  it.each([
    ['not on stage', { visible: false }],
    ['reduced motion', { reducedMotion: true }],
    ['the office switched off (Focus, nobody looking)', { enabled: false }],
    ['on a handoff task', { task: true }],
    ['walking', { moving: true }],
    ['entering', { entering: true }],
    ['needing the owner', { needsApproval: true }],
    ['showing an error or a block', { sad: true }],
    ['a reaction or a gag holds it', { busy: true }],
    ['not on its chair', { seated: false }],
    ['its own state sends it somewhere (the globe, the whiteboard)', { realPlaceIsDesk: false }],
  ] as const)('refuses while %s', (_name, over) => {
    expect(mayStartActivity('desk', ctx(over))).toBe(false);
    expect(mayStartActivity('trip', ctx(over))).toBe(false);
  });
});

describe('a desk activity', () => {
  it('holds each beat for its seconds and ends by itself, not cut', () => {
    const p = new ActivityPlayback();
    p.start(
      deskSpec({
        steps: [
          { ref: 'a', seconds: 1 },
          { ref: 'b', seconds: 2 },
        ],
      }),
    );
    const refs: (string | null)[] = [];
    let last = p.step(0.5, frame());
    for (let t = 0; t < 40; t++) {
      refs.push(last.ref);
      last = p.step(0.1, frame());
      if (last.ended) break;
    }
    expect(refs.slice(0, 3)).toEqual(['a', 'a', 'a']);
    expect(refs).toContain('b');
    expect(last.ended).toBe(true);
    expect(last.cut).toBe(false);
    expect(p.active).toBe(false);
  });

  it.each([
    ['gets up and walks', { moving: true }],
    ['is not seated any more', { seated: false }],
    ['takes a handoff', { task: true }],
    ['reduced motion turns on', { reducedMotion: true }],
    ['the office is switched off', { enabled: false }],
    ['needs the owner', { needsApproval: true }],
    ['shows an error', { sad: true }],
    ['the agent’s own state sends it away', { realPlaceIsDesk: false }],
    ['goes off stage', { visible: false }],
  ] as const)('ends at once, cut, when the character %s', (_name, over) => {
    const p = new ActivityPlayback();
    p.start(deskSpec());
    expect(p.step(0.1, frame()).active).toBe(true);
    const s = p.step(0.1, frame(over));
    expect(s.ended).toBe(true);
    expect(s.cut).toBe(true);
    expect(s.ref).toBeNull();
    expect(p.active).toBe(false);
  });

  it('carries on across the steady desk states (typing, reading, thinking) but not into a celebration', () => {
    const p = new ActivityPlayback();
    p.start(deskSpec());
    for (const state of ['type', 'read', 'think', 'runCommand', 'idle'] as AnimState[])
      expect(p.step(0.1, frame({ animState: state })).active).toBe(true);
    expect(p.step(0.1, frame({ animState: 'celebrate' })).ended).toBe(true);
  });

  it('a layer activity reports its gaze and no clip', () => {
    const p = new ActivityPlayback();
    p.start(
      deskSpec({ activity: 'glance', steps: [{ ref: null, seconds: 2.5 }], gaze: 'sideScreen' }),
    );
    const s = p.step(0.2, frame());
    expect(s.gaze).toBe('sideScreen');
    expect(s.ref).toBeNull();
    expect(s.place).toBeNull();
  });
});

describe('a trip: out, there, back', () => {
  function walkTrip() {
    const p = new ActivityPlayback();
    p.start(tripSpec());
    const phases: string[] = [];
    const places: (string | null)[] = [];
    let phase = p.phase;
    let since = 0;
    let last = null as ReturnType<ActivityPlayback['step']> | null;
    for (let i = 0; i < 900; i++) {
      const now = p.phase;
      if (now !== phase) {
        phase = now;
        since = 0;
      }
      since += 0.1;
      const s = p.step(
        0.1,
        frame({
          seated: now === 'back' && since >= 3,
          atPlace: now === 'out' && since >= 3,
          moving: (now === 'out' || now === 'back') && since < 3,
        }),
      );
      if (s.phase && phases[phases.length - 1] !== s.phase) phases.push(s.phase);
      if (s.phase) places.push(s.place);
      last = s;
      if (s.ended) break;
    }
    return { phases, places, ended: last?.ended === true, cut: last?.cut === true };
  }

  it('goes out to its place, plays its beats there, then goes home and is over when seated', () => {
    const r = walkTrip();
    expect(r.phases).toEqual(['out', 'do', 'back']);
    expect(r.ended).toBe(true);
    expect(r.cut).toBe(false);
    expect(r.places[0]).toBe('coffee');
    expect(r.places[r.places.length - 1]).toBeNull();
  });

  it('names the place only on the way out and while there, and the desk (null) on the way back', () => {
    const p = new ActivityPlayback();
    p.start(tripSpec());
    expect(p.step(0.1, frame({ seated: false, moving: true })).place).toBe('coffee');
    const there = p.step(0.1, frame({ seated: false, atPlace: true }));
    expect(there.phase).toBe('do');
    expect(there.place).toBe('coffee');
    expect(there.ref).toBe('proc:act.pour');
    // after its 7 s of beats it turns round
    let s = there;
    for (let i = 0; i < 80 && s.phase === 'do'; i++)
      s = p.step(0.1, frame({ seated: false, atPlace: true }));
    expect(s.phase).toBe('back');
    expect(s.place).toBeNull();
    expect(s.ref).toBeNull();
  });

  it('holds a clip only while it does its beats (a walk is the walk)', () => {
    const p = new ActivityPlayback();
    p.start(tripSpec());
    expect(p.step(0.1, frame({ seated: false, moving: true })).ref).toBeNull();
    expect(p.step(0.1, frame({ seated: false, atPlace: true })).ref).toBe('proc:act.pour');
  });

  it('hurries home, cut, the moment the agent needs the owner (out, there or already back)', () => {
    for (const when of ['out', 'do'] as const) {
      const p = new ActivityPlayback();
      p.start(tripSpec());
      p.step(0.1, frame({ seated: false, moving: true }));
      if (when === 'do') p.step(0.1, frame({ seated: false, atPlace: true }));
      const s = p.step(0.1, frame({ seated: false, needsApproval: true }));
      expect(s.phase).toBe('back');
      expect(s.hurry).toBe(true);
      expect(s.place).toBeNull();
      // seated again: over, and it counts as cut
      const first = p.step(0.5, frame({ seated: true, needsApproval: true }));
      const end = first.ended ? first : p.step(0.5, frame({ seated: true, needsApproval: true }));
      expect(end.ended).toBe(true);
      expect(end.cut).toBe(true);
    }
  });

  it('goes home calmly when reduced motion turns on or the office is switched off', () => {
    for (const over of [{ reducedMotion: true }, { enabled: false }] as const) {
      const p = new ActivityPlayback();
      p.start(tripSpec());
      p.step(0.1, frame({ seated: false, atPlace: true }));
      const s = p.step(0.1, frame({ seated: false, atPlace: true, ...over }));
      expect(s.phase).toBe('back');
      expect(s.hurry).toBe(false);
    }
  });

  it('a showing error or a block is hurried home too', () => {
    const p = new ActivityPlayback();
    p.start(tripSpec());
    p.step(0.1, frame({ seated: false, atPlace: true }));
    expect(p.step(0.1, frame({ seated: false, atPlace: true, sad: true })).hurry).toBe(true);
  });

  it('ends without walking anybody home when a handoff takes the character or its own state sends it somewhere', () => {
    for (const over of [{ task: true }, { realPlaceIsDesk: false }, { visible: false }] as const) {
      const p = new ActivityPlayback();
      p.start(tripSpec());
      p.step(0.1, frame({ seated: false, atPlace: true }));
      const s = p.step(0.1, frame({ seated: false, atPlace: true, ...over }));
      expect(s.ended).toBe(true);
      expect(s.released).toBe(true);
      expect(s.cut).toBe(true);
      expect(p.active).toBe(false);
    }
  });

  it('gives up a way out that never arrives (standing still short of the place, or too long) and goes home', () => {
    const stall = new ActivityPlayback();
    stall.start(tripSpec());
    let s = stall.step(0.1, frame({ seated: false, moving: true }));
    for (let t = 0; t < (STALL_S + 3) * 10 && s.phase === 'out'; t++)
      s = stall.step(0.1, frame({ seated: false, moving: false, atPlace: false }));
    expect(s.phase).toBe('back');

    const slow = new ActivityPlayback();
    slow.start(tripSpec());
    let q = slow.step(0.1, frame({ seated: false, moving: true }));
    for (let t = 0; t < (OUT_TIMEOUT_S + 2) * 10 && q.phase === 'out'; t++)
      q = slow.step(0.1, frame({ seated: false, moving: true }));
    expect(q.phase).toBe('back');
  });

  it('a way back that never ends is cut after BACK_TIMEOUT_S', () => {
    const p = new ActivityPlayback();
    p.start(tripSpec());
    p.step(0.1, frame({ seated: false, atPlace: true }));
    p.endSoon();
    let s = p.step(0.1, frame({ seated: false, moving: true }));
    let guard = 0;
    while (!s.ended && guard++ < (BACK_TIMEOUT_S + 3) * 10)
      s = p.step(0.1, frame({ seated: false, moving: true }));
    expect(s.ended).toBe(true);
  });

  it('endSoon turns a trip round (a chat whose other half left) and drops a desk activity', () => {
    const t = new ActivityPlayback();
    t.start(tripSpec());
    t.step(0.1, frame({ seated: false, atPlace: true }));
    t.endSoon();
    expect(t.phase).toBe('back');
    const d = new ActivityPlayback();
    d.start(deskSpec());
    d.endSoon();
    expect(d.active).toBe(false);
  });

  it('cancel drops everything at once', () => {
    const p = new ActivityPlayback();
    p.start(tripSpec());
    expect(p.cancel()).toBe(true);
    expect(p.active).toBe(false);
    expect(p.step(0.1, frame()).active).toBe(false);
    expect(p.cancel()).toBe(false);
  });
});

describe('beats', () => {
  it('beatAt finds the beat and holds the last one', () => {
    const steps = [
      { ref: 'a', seconds: 2 },
      { ref: 'b', seconds: 3 },
    ];
    expect(beatAt(steps, 0).index).toBe(0);
    expect(beatAt(steps, 1.99).index).toBe(0);
    expect(beatAt(steps, 2).index).toBe(1);
    expect(beatAt(steps, 4.9).index).toBe(1);
    expect(beatAt(steps, 99).index).toBe(1);
    expect(totalSeconds(steps)).toBe(5);
  });
});
