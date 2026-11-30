// the overlay's event reactions

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MIN_GAP_S,
  QUIET_REACTIONS,
  REACTION_COOLDOWN_S,
  REACTION_KINDS,
  WAITING_LONG_S,
  type ReactionAgentView,
  type ReactionKind,
} from '@shared/animationReactions';
import type { Buddy, Session } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import { makeSim, run } from '../sim/simTestKit';
import { GESTURES } from '../sim/vocab';
import { EventReactions, REACTION_GESTURE, RETRY_SECONDS, playReaction } from './eventReactions';

// A mini that stands still doing nothing in particular (the idle picker is off).
function calm(sim: Simulation, id: string): Buddy {
  const b = sim.buddies.get(id)!;
  sim.interrupt(b, 'test');
  sim.endScript(b);
  b.nextPickAt = Infinity;
  b.gait = 'stand';
  b.pose = 'stand';
  b.upper = null;
  b.gesture = null;
  b.surface = 'floor';
  b.pop = 1;
  return b;
}

function setup(n = 3, options: Parameters<typeof makeSim>[1] = {}) {
  const sim = makeSim(n, { seed: 11, ...options });
  run(sim, 1);
  for (const b of sim.order) calm(sim, b.id);
  return sim;
}

const view = (id: string, patch: Partial<ReactionAgentView> = {}): ReactionAgentView => ({
  config: { id },
  visual: 'idle',
  busy: false,
  currentTurnId: null,
  lastTest: null,
  pendingApprovals: [],
  ...patch,
});

const snapshot = (b: Buddy) => ({
  x: b.x,
  y: b.y,
  behavior: b.behavior,
  kind: b.behaviorKind,
  pose: b.pose,
  visual: b.visual,
});

function advance(sim: Simulation, er: EventReactions, seconds: number, each?: () => void): void {
  run(sim, seconds, () => {
    er.update();
    each?.();
  });
}

describe('playReaction: one gesture over the pose', () => {
  it('plays the gesture of each reaction on a calm mini, and changes nothing else about it', () => {
    const sim = setup(1);
    const b = sim.order[0]!;
    for (const kind of REACTION_KINDS) {
      if (kind === 'footTap' || kind === 'watchCheck') continue; // the waiting pair belongs to a mini that needs you
      const before = snapshot(b);
      expect(playReaction(sim, b, kind), kind).toBe('played');
      expect(b.gesture?.id, kind).toBe(REACTION_GESTURE[kind]);
      run(sim, GESTURES[REACTION_GESTURE[kind]].dur / 0.8 + 0.3); // the mini's own tempo is within 10 percent
      expect(b.gesture, kind).toBeNull();
      expect(snapshot(b), kind).toEqual(before);
    }
  });

  it('every reaction has a gesture of the vocabulary', () => {
    for (const kind of REACTION_KINDS) expect(GESTURES[REACTION_GESTURE[kind]], kind).toBeDefined();
  });

  it('a seated mini yawns instead of stretching to its toes', () => {
    const sim = setup(1);
    const b = sim.order[0]!;
    b.pose = 'sit_type';
    expect(playReaction(sim, b, 'stretchYawn')).toBe('played');
    expect(b.gesture?.id).toBe('yawn');
    const standing = setup(1).order[0]!;
    const sim2 = setup(1);
    expect(playReaction(sim2, sim2.order[0]!, 'stretchYawn')).toBe('played');
    expect(sim2.order[0]!.gesture?.id).toBe('stretch_yawn');
    void standing;
  });

  it('waits for a calm moment ("later") instead of cutting across a walk, a hop, another gesture, the owner or busy hands', () => {
    const sim = setup(1);
    const b = sim.order[0]!;
    const cases: [string, () => void, () => void][] = [
      ['walking', () => (b.gait = 'walk'), () => (b.gait = 'stand')],
      ['running', () => (b.gait = 'run'), () => (b.gait = 'stand')],
      ['in the air', () => (b.surface = 'air'), () => (b.surface = 'floor')],
      ['held by the owner', () => (b.held = true), () => (b.held = false)],
      ['mid-gesture', () => b.play('wave'), () => (b.gesture = null)],
      ['popping in', () => (b.pop = 0.5), () => (b.pop = 1)],
      ['a folder in its arms', () => (b.upper = 'carry'), () => (b.upper = null)],
      ['lying on its stomach', () => (b.pose = 'prone_read'), () => (b.pose = 'stand')],
      ['mid-hop', () => (b.pose = 'jump_up'), () => (b.pose = 'stand')],
      ['on a handoff run', () => (b.behavior = 'handoff'), () => (b.behavior = null)],
    ];
    for (const [label, on, off] of cases) {
      on();
      expect(playReaction(sim, b, 'fistPump'), label).toBe('later');
      expect(b.gesture?.id === 'fist_pump', label).toBe(false);
      off();
      b.gesture = null;
      expect(playReaction(sim, b, 'fistPump'), `${label}, once calm`).toBe('played');
      b.gesture = null;
    }
  });

  it('never for a helper, a mini in a game with a friend, reduced motion or quiet hours', () => {
    const sim = setup(2);
    const [a, c] = sim.order as [Buddy, Buddy];
    const session = {
      id: 1,
      behavior: 'soccer',
      members: [a, c],
      big: true,
      startedAt: 0,
    } as Session;
    a.session = session;
    expect(playReaction(sim, a, 'fistPump')).toBe('skip');
    a.session = null;
    sim.setReducedMotion(true);
    for (const kind of REACTION_KINDS) expect(playReaction(sim, a, kind), kind).toBe('skip');
    sim.setReducedMotion(false);
    expect(playReaction(sim, a, 'fistPump')).toBe('played');
    const night = setup(1, { hourOf: () => 23 });
    expect(night.isQuiet()).toBe(true);
    for (const kind of REACTION_KINDS)
      expect(playReaction(night, night.order[0]!, kind), kind).toBe('skip');
    const helper = sim.addBuddy({ id: 'h', name: 'Helper', color: '#fff', helperOf: 'a0' });
    expect(playReaction(sim, helper, 'fistPump')).toBe('skip');
  });
});

describe('a mini that needs the owner', () => {
  const needy = () => {
    const sim = setup(2);
    const b = sim.order[0]!;
    sim.setAgent(b.id, {
      visual: 'needs_approval',
      label: 'Edit app.ts?',
      needsApproval: true,
      waitingSince: Date.now(),
    });
    return { sim, b };
  };

  it('only the waiting pair plays: a foot tap or a glance at the watch, in place', () => {
    const { sim, b } = needy();
    expect(b.attention).toBe(true);
    for (const kind of REACTION_KINDS) {
      const waiting = kind === 'footTap' || kind === 'watchCheck';
      b.gesture = null;
      b.gait = 'stand';
      b.pose = 'stand';
      expect(playReaction(sim, b, kind), kind).toBe(waiting ? 'played' : 'skip');
    }
  });

  it('stays exactly where it is, holds its flag and stays interactive while it taps and glances', () => {
    const { sim, b } = needy();
    // let it make its one calm walk to the front slot and settle, then react twice
    run(sim, 14);
    expect(b.attention).toBe(true);
    const settled = snapshot(b);
    expect(settled.kind).toBe('work');
    const gestures = ['foot_tap', 'watch_check'];
    for (const kind of ['footTap', 'watchCheck'] as const) {
      let outcome = playReaction(sim, b, kind);
      for (let i = 0; i < 90 && outcome === 'later'; i++) {
        run(sim, 0.1);
        outcome = playReaction(sim, b, kind); // the hop of the attention loop is over in under a second
      }
      expect(outcome, kind).toBe('played');
      expect(gestures).toContain(b.gesture?.id);
      const x0 = b.x;
      run(sim, GESTURES[b.gesture!.id].dur + 0.3);
      expect(b.x, `${kind} moved it`).toBe(x0);
      expect(b.attention).toBe(true);
      expect(b.upper).toBe('flag');
      expect(b.behaviorKind).toBe('work');
      expect(b.surface).toBe('floor');
    }
    expect(Math.abs(b.x - settled.x)).toBeLessThan(1);
  });

  it('the foot tap is legs only and the glance owns the head and the left arm only (the flag arm is untouched)', () => {
    expect(GESTURES.foot_tap.mask).toBe('legs');
    expect(GESTURES.watch_check.mask).toBe('headL');
  });
});

describe('EventReactions: agent events become reactions', () => {
  function rig(options: { rng?: () => number; n?: number; sim?: Simulation } = {}) {
    const sim = options.sim ?? setup(options.n ?? 3);
    let now = 1_700_000_000_000;
    const er = new EventReactions(sim, { nowMs: () => now, rng: options.rng ?? (() => 0) });
    return {
      sim,
      er,
      tick: (ms: number) => (now += ms),
      now: () => now,
    };
  }
  const test = (passed: boolean, ts: number, toolUseId: string) => ({ passed, ts, toolUseId });

  it('a failing test makes the agent facepalm (after a beat), once; a second failure inside the cooldown does nothing', () => {
    const { sim, er, now, tick } = rig();
    er.observe(view('a0'));
    er.observe(view('a0', { lastTest: test(false, now(), 't1') }));
    expect(er.played).toHaveLength(0); // not on the same frame: a short beat first
    advance(sim, er, 1.5);
    expect(er.played.map((p) => [p.agentId, p.kind])).toEqual([['a0', 'facepalm']]);
    tick(5000);
    er.observe(view('a0', { lastTest: test(false, now(), 't2') }));
    advance(sim, er, 12);
    expect(er.played).toHaveLength(1);
    tick(REACTION_COOLDOWN_S.facepalm * 1000);
    run(sim, REACTION_COOLDOWN_S.facepalm);
    er.observe(view('a0', { lastTest: test(false, now(), 't3') }));
    advance(sim, er, 1.5);
    expect(er.played).toHaveLength(2);
  });

  it('a passing test is a small fist pump; the failing one is a head shake when the dice say so', () => {
    const a = rig({ rng: () => 0.99 });
    a.er.observe(view('a1'));
    a.er.observe(view('a1', { lastTest: test(true, a.now(), 'p1') }));
    a.er.observe(view('a2'));
    a.er.observe(view('a2', { lastTest: test(false, a.now(), 'f1') }));
    advance(a.sim, a.er, 1.5);
    const by = Object.fromEntries(a.er.played.map((p) => [p.agentId, p.kind]));
    expect(by).toEqual({ a1: 'fistPump', a2: 'headShake' });
  });

  it('a test result that was already old when the overlay first saw the agent is history, not news', () => {
    const { sim, er, now } = rig();
    er.observe(view('a0', { lastTest: test(false, now() - 120_000, 'old') }));
    advance(sim, er, 3);
    expect(er.played).toHaveLength(0);
  });

  it('still waiting after 20 s: a foot tap or a glance at the watch, in place, once', () => {
    const { sim, er, now, tick } = rig();
    const b = sim.buddies.get('a0')!;
    sim.setAgent('a0', {
      visual: 'needs_approval',
      label: 'Run npm test?',
      needsApproval: true,
      waitingSince: now(),
    });
    const waiting = view('a0', { visual: 'needs_approval', pendingApprovals: [{}] });
    er.observe(waiting);
    // before the 20 s: nothing
    for (let s = 0; s < WAITING_LONG_S - 1; s++) {
      tick(1000);
      advance(sim, er, 1);
    }
    expect(er.played).toHaveLength(0);
    // wait for a calm moment of the attention loop, then it plays
    for (let s = 0; s < 6; s++) {
      tick(1000);
      advance(sim, er, 1);
    }
    expect(er.played.map((p) => p.kind)).toEqual(['footTap']);
    const x = b.x;
    advance(sim, er, 4);
    expect(b.x).toBe(x);
    expect(b.attention).toBe(true);
    // not again for the same wait
    for (let s = 0; s < 40; s++) {
      tick(1000);
      advance(sim, er, 1);
    }
    expect(er.played).toHaveLength(1);
  });

  it('while an agent needs the owner a failing test earns nothing', () => {
    const { sim, er, now } = rig();
    sim.setAgent('a0', {
      visual: 'needs_approval',
      label: '?',
      needsApproval: true,
      waitingSince: now(),
    });
    er.observe(view('a0', { visual: 'needs_approval', pendingApprovals: [{}] }));
    er.observe(
      view('a0', {
        visual: 'needs_approval',
        pendingApprovals: [{}],
        lastTest: test(false, now(), 'x'),
      }),
    );
    advance(sim, er, 3);
    expect(er.played).toHaveLength(0);
    expect(er.pending).toBe(0);
  });

  it('a long turn ends: a phew once the celebration is over, then a stretch and a yawn', () => {
    const { sim, er, now, tick } = rig();
    er.observe(view('a0'));
    er.observe(view('a0', { busy: true, visual: 'editing', currentTurnId: 't' }));
    tick(11 * 60_000);
    er.observe(view('a0', { busy: false, visual: 'done' }));
    advance(sim, er, 2);
    expect(er.played).toHaveLength(0); // the celebration first
    advance(sim, er, 14);
    expect(er.played.map((p) => p.kind)).toEqual(['phew', 'stretchYawn']);
    expect(now()).toBeGreaterThan(0);
  });

  it('a short turn earns nothing', () => {
    const { sim, er, tick } = rig();
    er.observe(view('a0', { busy: true, visual: 'editing' }));
    tick(30_000);
    er.observe(view('a0', { busy: false, visual: 'done' }));
    advance(sim, er, 15);
    expect(er.played).toHaveLength(0);
  });

  it('Focus mode lets only the quiet reactions through', () => {
    const quiet = rig({ rng: () => 0.99 });
    quiet.er.setFocus(true);
    quiet.er.observe(view('a1'));
    quiet.er.observe(view('a1', { lastTest: test(true, quiet.now(), 'p') })); // a fist pump: not quiet
    quiet.er.observe(view('a2'));
    quiet.er.observe(view('a2', { lastTest: test(false, quiet.now(), 'f') })); // a head shake: quiet
    advance(quiet.sim, quiet.er, 2);
    expect(quiet.er.played.map((p) => p.kind)).toEqual(['headShake']);
    expect(QUIET_REACTIONS).toContain('headShake');
    quiet.er.setFocus(false);
    quiet.er.observe(view('a1', { lastTest: test(true, quiet.now(), 'p2') }));
    advance(quiet.sim, quiet.er, 2);
    expect(quiet.er.played.map((p) => p.kind)).toEqual(['headShake', 'fistPump']);
  });

  it('reduced motion turns every reaction off', () => {
    const { sim, er, now } = rig();
    sim.setReducedMotion(true);
    er.observe(view('a0'));
    er.observe(view('a0', { lastTest: test(false, now(), 'x') }));
    er.observe(view('a1'));
    er.observe(view('a1', { lastTest: test(true, now(), 'y') }));
    advance(sim, er, 3);
    expect(er.played).toHaveLength(0);
    expect(er.pending).toBe(0);
    for (const kind of REACTION_KINDS) expect(er.fire('a0', kind), kind).toBe('skip');
  });

  it('quiet hours turn them off too (naps only)', () => {
    const night = setup(2, { hourOf: () => 23 });
    const { sim, er, now } = rig({ sim: night });
    er.observe(view('a0'));
    er.observe(view('a0', { lastTest: test(false, now(), 'x') }));
    advance(sim, er, 3);
    expect(er.played).toHaveLength(0);
    expect(er.gateFor('a0')).toBeNull();
  });

  it('a mini that is walking or in the owner hand waits (up to RETRY_SECONDS) and then plays; if it never settles the reaction is dropped', () => {
    const { sim, er, now } = rig();
    const b = sim.buddies.get('a0')!;
    er.observe(view('a0'));
    b.held = true;
    er.observe(view('a0', { lastTest: test(true, now(), 'x') }));
    advance(sim, er, 3);
    expect(er.played).toHaveLength(0);
    expect(er.pending).toBeGreaterThan(0);
    b.held = false;
    advance(sim, er, 1);
    expect(er.played.map((p) => p.kind)).toEqual(['fistPump']);

    // never settles: dropped
    const other = rig({ n: 2 });
    const walker = other.sim.buddies.get('a1')!;
    other.er.observe(view('a1'));
    walker.gait = 'walk';
    other.er.observe(view('a1', { lastTest: test(true, other.now(), 'y') }));
    advance(other.sim, other.er, RETRY_SECONDS + 3, () => (walker.gait = 'walk'));
    expect(other.er.played).toHaveLength(0);
    expect(other.er.pending).toBe(0);
  });

  it('two reactions of one agent are never closer than the minimum gap', () => {
    const { sim, er, now, tick } = rig({ rng: () => 0.99 });
    er.observe(view('a0'));
    er.observe(view('a0', { lastTest: test(false, now(), 'f') }));
    tick(1000);
    advance(sim, er, 1);
    er.observe(view('a0', { lastTest: test(true, now(), 'p') }));
    advance(sim, er, 25);
    expect(er.played.map((p) => p.kind)).toEqual(['headShake', 'fistPump']);
    expect(er.played[1]!.at - er.played[0]!.at).toBeGreaterThanOrEqual(MIN_GAP_S - 0.1);
  });

  it('a removed agent has nothing left queued', () => {
    const { sim, er, now } = rig();
    er.observe(view('a0'));
    er.observe(view('a0', { lastTest: test(false, now(), 'x') }));
    er.forget('a0');
    advance(sim, er, 3);
    expect(er.played).toHaveLength(0);
    expect(er.pending).toBe(0);
  });

  it('the same day gives the same reactions (the simulation stays deterministic)', () => {
    const day = (): string => {
      const { sim, er, now, tick } = rig({ rng: () => 0.3 });
      for (const id of ['a0', 'a1', 'a2']) er.observe(view(id));
      er.observe(view('a0', { lastTest: test(false, now(), 'f') }));
      er.observe(view('a1', { lastTest: test(true, now(), 'p') }));
      for (let i = 0; i < 20; i++) {
        tick(1000);
        advance(sim, er, 1);
      }
      return JSON.stringify([
        er.played,
        sim.order.map((b) => [b.x, b.y, b.pose, b.gesture?.id ?? null, b.gestureSerial]),
        sim.fx.length,
      ]);
    };
    expect(day()).toBe(day());
  });

  it('a reaction never lengthens or delays a behaviour: the scheduler runs on untouched', () => {
    const with_ = setup(3);
    const without = setup(3);
    for (const sim of [with_, without])
      for (const b of sim.order)
        sim.setAgent(b.id, {
          visual: 'editing',
          label: 'x',
          needsApproval: false,
          waitingSince: null,
        });
    const er = new EventReactions(with_, { rng: () => 0.5 });
    for (let i = 0; i < 600; i++) {
      if (i % 90 === 0) er.fire(`a${(i / 90) % 3}`, 'fistPump');
      with_.step(1 / 30);
      without.step(1 / 30);
    }
    for (let i = 0; i < 3; i++) {
      const a = with_.order[i]!;
      const b = without.order[i]!;
      expect([a.x, a.y, a.behavior, a.pose]).toEqual([b.x, b.y, b.behavior, b.pose]);
    }
  });
});

describe('layering and zero-AI', () => {
  it('the reaction module is pure data: no three.js, no DOM, no window.crew, no timers', () => {
    const code = readFileSync(join(__dirname, 'eventReactions.ts'), 'utf8');
    expect(code).not.toMatch(
      /from 'three'|window\.|document\.|setTimeout|setInterval|requestAnimationFrame/,
    );
    expect(code).not.toMatch(
      /mintTicket|spendTicket|startTurn|\.send\(|AgentManager|\bspawn\b|\bfetch\s*\(/,
    );
  });

  it('the kinds the module can play are exactly the shared ones', () => {
    expect(Object.keys(REACTION_GESTURE).sort()).toEqual(
      [...REACTION_KINDS].sort() as ReactionKind[],
    );
  });
});
