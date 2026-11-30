import { describe, expect, it } from 'vitest';
import {
  ANIMAL_FORM,
  ANIMAL_REACTIONS,
  FRESH_TEST_MS,
  LONG_TURN_S,
  MAX_PER_WINDOW,
  MIN_GAP_S,
  PHEW_TURN_S,
  QUIET_REACTIONS,
  REACTION_COOLDOWN_S,
  REACTION_KINDS,
  REACTION_SECONDS,
  ReactionScheduler,
  ReactionTracker,
  STALE_AFTER_S,
  WAITING_LONG_S,
  gateReaction,
  planReactions,
  type ReactionAgentView,
  type ReactionGate,
} from './animationReactions';

const OPEN: ReactionGate = { reducedMotion: false, focus: false, needsYou: false };
const never = () => 0.99;
const always = () => 0;

function agent(id: string, patch: Partial<ReactionAgentView> = {}): ReactionAgentView {
  return {
    config: { id },
    visual: 'idle',
    busy: false,
    currentTurnId: null,
    lastTest: null,
    pendingApprovals: [],
    ...patch,
  };
}

describe('planReactions: what an event earns', () => {
  it('a failing test is a facepalm or a head shake', () => {
    expect(planReactions({ kind: 'testFail' }, always)[0]!.kind).toBe('facepalm');
    expect(planReactions({ kind: 'testFail' }, never)[0]!.kind).toBe('headShake');
  });

  it('a passing test and a merged review are a small fist pump', () => {
    expect(planReactions({ kind: 'testPass' }, never)[0]!.kind).toBe('fistPump');
    expect(planReactions({ kind: 'reviewMerged' }, never)[0]!.kind).toBe('fistPump');
  });

  it('waiting on the owner is a foot tap or a glance at the watch', () => {
    const kinds = new Set(
      [always, never].map((r) => planReactions({ kind: 'waitingLong', seconds: 21 }, r)[0]!.kind),
    );
    expect(kinds).toEqual(new Set(['footTap', 'watchCheck']));
  });

  it('a turn earns a phew after 3 minutes and a stretch and yawn after 10, but nothing for a short one', () => {
    expect(planReactions({ kind: 'turnEnded', seconds: PHEW_TURN_S - 1 }, never)).toEqual([]);
    const phew = planReactions({ kind: 'turnEnded', seconds: PHEW_TURN_S + 1 }, never);
    expect(phew.map((p) => p.kind)).toEqual(['phew']);
    const long = planReactions({ kind: 'turnEnded', seconds: LONG_TURN_S + 1 }, never);
    expect(long.map((p) => p.kind)).toEqual(['phew', 'stretchYawn']);
    // the phew waits for the celebration to end, the stretch comes after the phew
    expect(long[0]!.delayS).toBeGreaterThan(3);
    expect(long[1]!.delayS).toBeGreaterThan(long[0]!.delayS);
  });

  it('opening Crew Wrapped earns the busiest agent one small fist pump, and Focus mode and reduced motion hold it back', () => {
    const [plan] = planReactions({ kind: 'wrappedOpened' }, never);
    expect(plan).toMatchObject({ kind: 'fistPump', cause: 'wrappedOpened' });
  });

  it('a new rank earns one small fist pump', () => {
    expect(planReactions({ kind: 'rankUp' }, never)).toEqual([
      { kind: 'fistPump', delayS: 0.6, cause: 'rankUp' },
    ]);
    expect(gateReaction('fistPump', OPEN)).toBe('play');
    expect(gateReaction('fistPump', { ...OPEN, reducedMotion: true })).toBe('skip');
    expect(gateReaction('fistPump', { ...OPEN, focus: true })).toBe('skip');
    expect(gateReaction('fistPump', { ...OPEN, needsYou: true })).toBe('skip');
  });

  it('a landed folder is a high-five with the partner named', () => {
    const [plan] = planReactions({ kind: 'handoffLanded', partnerId: 'b' }, never);
    expect(plan).toMatchObject({ kind: 'highFive', partnerId: 'b' });
  });

  it('every reaction is short (a beat, not a scene) and has an animal form', () => {
    for (const kind of REACTION_KINDS) {
      expect(REACTION_SECONDS[kind]).toBeGreaterThan(0.5);
      expect(REACTION_SECONDS[kind]).toBeLessThanOrEqual(3.5);
      expect(ANIMAL_REACTIONS).toContain(ANIMAL_FORM[kind]);
    }
    expect(new Set(Object.values(ANIMAL_FORM))).toEqual(new Set(ANIMAL_REACTIONS));
  });
});

describe('gateReaction', () => {
  it('reduced motion turns every reaction off', () => {
    for (const kind of REACTION_KINDS) {
      expect(gateReaction(kind, { ...OPEN, reducedMotion: true })).toBe('skip');
      expect(gateReaction(kind, { reducedMotion: true, focus: false, needsYou: true })).toBe(
        'skip',
      );
    }
  });

  it('while the agent needs the owner only the waiting pair plays', () => {
    const gate = { ...OPEN, needsYou: true };
    for (const kind of REACTION_KINDS) {
      const waiting = kind === 'footTap' || kind === 'watchCheck';
      expect(gateReaction(kind, gate)).toBe(waiting ? 'play' : 'skip');
    }
  });

  it('the waiting pair is for a wait: with nothing to wait for it does not play', () => {
    expect(gateReaction('footTap', OPEN)).toBe('skip');
    expect(gateReaction('watchCheck', OPEN)).toBe('skip');
  });

  it('Focus mode keeps only the quiet reactions', () => {
    const gate = { ...OPEN, focus: true };
    for (const kind of REACTION_KINDS) {
      const waitingOnly = kind === 'footTap' || kind === 'watchCheck';
      if (waitingOnly) continue;
      expect(gateReaction(kind, gate)).toBe(QUIET_REACTIONS.includes(kind) ? 'play' : 'skip');
    }
    expect(gateReaction('fistPump', gate)).toBe('skip');
    expect(gateReaction('highFive', gate)).toBe('skip');
    expect(gateReaction('headShake', gate)).toBe('play');
  });
});

describe('ReactionScheduler', () => {
  it('a failing test plays after its short delay, once', () => {
    const s = new ReactionScheduler(always);
    s.request('a', { kind: 'testFail' }, OPEN, 100);
    expect(s.drain(100, () => OPEN)).toEqual([]); // not yet
    const due = s.drain(100.5, () => OPEN);
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ agentId: 'a', kind: 'facepalm', cause: 'testFail' });
    expect(s.drain(101, () => OPEN)).toEqual([]);
  });

  it('cooldown: a second failure inside the cooldown earns nothing, after it earns one again', () => {
    const s = new ReactionScheduler(always);
    s.request('a', { kind: 'testFail' }, OPEN, 0);
    s.drain(1, () => OPEN);
    expect(s.request('a', { kind: 'testFail' }, OPEN, 5)).toEqual([]);
    expect(
      s.request('a', { kind: 'testFail' }, OPEN, REACTION_COOLDOWN_S.facepalm + 2),
    ).toHaveLength(1);
  });

  it('cooldowns are per agent', () => {
    const s = new ReactionScheduler(always);
    s.request('a', { kind: 'testFail' }, OPEN, 0);
    s.drain(1, () => OPEN);
    expect(s.request('b', { kind: 'testFail' }, OPEN, 2)).toHaveLength(1);
  });

  it('the failing pair shares a cooldown (a head shake right after a facepalm is not allowed)', () => {
    const s = new ReactionScheduler(always);
    s.request('a', { kind: 'testFail' }, OPEN, 0);
    s.drain(1, () => OPEN);
    const other = new ReactionScheduler(never);
    expect(other.cooledDown('a', 'headShake', 2)).toBe(true);
    expect(s.cooledDown('a', 'headShake', 2)).toBe(false);
  });

  it('never during needs-you, and never with reduced motion, at request time', () => {
    const s = new ReactionScheduler(always);
    expect(s.request('a', { kind: 'testFail' }, { ...OPEN, needsYou: true }, 0)).toEqual([]);
    expect(s.request('a', { kind: 'testPass' }, { ...OPEN, needsYou: true }, 0)).toEqual([]);
    expect(s.request('a', { kind: 'testFail' }, { ...OPEN, reducedMotion: true }, 0)).toEqual([]);
    expect(s.pending).toBe(0);
  });

  it('the gate is checked again when a delayed reaction comes due', () => {
    const s = new ReactionScheduler(always);
    s.request('a', { kind: 'testFail' }, OPEN, 0);
    // the agent now needs the user: the facepalm is dropped, not played late
    expect(s.drain(1, () => ({ ...OPEN, needsYou: true }))).toEqual([]);
    expect(s.pending).toBe(0);
    s.request('b', { kind: 'testPass' }, OPEN, 0);
    expect(s.drain(1, () => ({ ...OPEN, reducedMotion: true }))).toEqual([]);
    s.request('c', { kind: 'testPass' }, OPEN, 0);
    expect(s.drain(1, () => ({ ...OPEN, focus: true }))).toEqual([]);
  });

  it('in Focus mode a failing test is always the quiet variant, never lost to the roll of the dice', () => {
    for (const rng of [always, never]) {
      expect(planReactions({ kind: 'testFail' }, rng, true)[0]!.kind).toBe('headShake');
      const s = new ReactionScheduler(rng);
      const focus = { ...OPEN, focus: true };
      expect(s.request('a', { kind: 'testFail' }, focus, 0).map((p) => p.kind)).toEqual([
        'headShake',
      ]);
    }
    expect(planReactions({ kind: 'testFail' }, always, false)[0]!.kind).toBe('facepalm');
  });

  it('Focus mode lets only the quiet ones through', () => {
    const s = new ReactionScheduler(never);
    const focus = { ...OPEN, focus: true };
    expect(s.request('a', { kind: 'testPass' }, focus, 0)).toEqual([]);
    expect(s.request('a', { kind: 'testFail' }, focus, 0).map((p) => p.kind)).toEqual([
      'headShake',
    ]);
    expect(s.request('b', { kind: 'handoffLanded', partnerId: 'a' }, focus, 0)).toEqual([]);
  });

  it('a waiting agent gets its foot tap while it needs the owner', () => {
    const s = new ReactionScheduler(always);
    const gate = { ...OPEN, needsYou: true };
    const planned = s.request('a', { kind: 'waitingLong', seconds: 21 }, gate, 0);
    expect(planned.map((p) => p.kind)).toEqual(['footTap']);
    expect(s.drain(0, () => gate).map((d) => d.kind)).toEqual(['footTap']);
    // answered before it came due: dropped
    s.request('b', { kind: 'waitingLong', seconds: 21 }, gate, 100);
    expect(s.drain(100, () => OPEN)).toEqual([]);
  });

  it('two reactions for one agent are at least MIN_GAP_S apart; the second waits rather than stacking', () => {
    const s = new ReactionScheduler(always);
    s.request('a', { kind: 'testFail' }, OPEN, 0);
    expect(s.drain(1, () => OPEN)).toHaveLength(1);
    s.request('a', { kind: 'testPass' }, OPEN, 2); // a different family
    expect(s.drain(3, () => OPEN)).toEqual([]);
    expect(s.pending).toBe(1);
    expect(s.drain(1 + MIN_GAP_S + 0.1, () => OPEN).map((d) => d.kind)).toEqual(['fistPump']);
  });

  it('a held-back reaction that has gone stale is dropped', () => {
    const s = new ReactionScheduler(always);
    s.request('a', { kind: 'testFail' }, OPEN, 0);
    s.drain(1, () => OPEN);
    s.request('a', { kind: 'testPass' }, OPEN, 2);
    expect(s.drain(2 + STALE_AFTER_S + 5, () => ({ ...OPEN }))).toEqual([]);
    expect(s.pending).toBe(0);
  });

  it('a whole office reacting at once is capped, the rest follow', () => {
    const s = new ReactionScheduler(never);
    for (let i = 0; i < 12; i++) s.request(`a${i}`, { kind: 'testPass' }, OPEN, 0);
    expect(s.drain(1, () => OPEN)).toHaveLength(MAX_PER_WINDOW);
    expect(s.pending).toBe(12 - MAX_PER_WINDOW);
    // later windows drain the rest (until they go stale)
    expect(s.drain(12, () => OPEN).length).toBeGreaterThan(0);
  });

  it('a removed agent has nothing left queued and no cooldown', () => {
    const s = new ReactionScheduler(always);
    s.request('a', { kind: 'testFail' }, OPEN, 0);
    s.forget('a');
    expect(s.pending).toBe(0);
    expect(s.cooledDown('a', 'facepalm', 0)).toBe(true);
  });

  it('a gone agent (no gate) drops its reaction', () => {
    const s = new ReactionScheduler(always);
    s.request('a', { kind: 'testFail' }, OPEN, 0);
    expect(s.drain(1, () => null)).toEqual([]);
    expect(s.pending).toBe(0);
  });

  it('phew then stretch and yawn come in that order for a long turn', () => {
    const s = new ReactionScheduler(never);
    s.request('a', { kind: 'turnEnded', seconds: LONG_TURN_S + 5 }, OPEN, 0);
    const first = s.drain(4, () => OPEN);
    expect(first.map((d) => d.kind)).toEqual(['phew']);
    const second = s.drain(9, () => OPEN);
    expect(second.map((d) => d.kind)).toEqual(['stretchYawn']);
  });
});

describe('ReactionTracker', () => {
  const test = (passed: boolean, ts: number, id = 't1') => ({ passed, ts, toolUseId: id });

  it('the first snapshot is a baseline: an old test result is history, not news', () => {
    const t = new ReactionTracker();
    const now = 1_000_000;
    expect(
      t.observe(agent('a', { lastTest: test(false, now - FRESH_TEST_MS - 1000) }), now),
    ).toEqual([]);
    expect(
      t.observe(agent('a', { lastTest: test(false, now - FRESH_TEST_MS - 1000) }), now + 500),
    ).toEqual([]);
  });

  it('a new test result is an event, once', () => {
    const t = new ReactionTracker();
    t.observe(agent('a'), 0);
    expect(t.observe(agent('a', { lastTest: test(false, 10, 'x') }), 10)).toEqual([
      { kind: 'testFail' },
    ]);
    expect(t.observe(agent('a', { lastTest: test(false, 10, 'x') }), 20)).toEqual([]);
    expect(t.observe(agent('a', { lastTest: test(true, 30, 'y') }), 30)).toEqual([
      { kind: 'testPass' },
    ]);
  });

  it('a fresh result seen on the first snapshot still counts', () => {
    const t = new ReactionTracker();
    expect(t.observe(agent('a', { lastTest: test(true, 99_000) }), 100_000)).toEqual([
      { kind: 'testPass' },
    ]);
  });

  it('a turn that ends reports how long it ran, and an error ending reports nothing', () => {
    const t = new ReactionTracker();
    t.observe(agent('a'), 0);
    t.observe(agent('a', { busy: true, visual: 'editing' }), 1000);
    const events = t.observe(agent('a', { busy: false, visual: 'done' }), 1000 + 12 * 60_000);
    expect(events).toEqual([{ kind: 'turnEnded', seconds: 12 * 60 }]);
    t.observe(agent('a', { busy: true, visual: 'editing' }), 20_000_000);
    expect(t.observe(agent('a', { busy: false, visual: 'error' }), 20_100_000)).toEqual([]);
  });

  it('waiting: the event is raised once, after 20 s, and again for the next wait', () => {
    const t = new ReactionTracker();
    const waiting = agent('a', { visual: 'needs_approval', pendingApprovals: [{}] });
    t.observe(agent('a'), 0);
    t.observe(waiting, 1000);
    expect(t.tick([waiting], 1000 + (WAITING_LONG_S - 1) * 1000)).toEqual([]);
    const fired = t.tick([waiting], 1000 + WAITING_LONG_S * 1000);
    expect(fired).toHaveLength(1);
    expect(fired[0]).toMatchObject({ agentId: 'a', event: { kind: 'waitingLong' } });
    expect(t.tick([waiting], 1000 + 60_000)).toEqual([]);
    // answered, then a new request
    t.observe(agent('a', { visual: 'editing', busy: true }), 70_000);
    t.observe(waiting, 80_000);
    expect(t.tick([waiting], 80_000 + WAITING_LONG_S * 1000)).toHaveLength(1);
  });

  it('a wait that was answered before 20 s never fires', () => {
    const t = new ReactionTracker();
    const waiting = agent('a', { visual: 'needs_approval', pendingApprovals: [{}] });
    t.observe(agent('a'), 0);
    t.observe(waiting, 1000);
    t.observe(agent('a', { busy: true, visual: 'editing' }), 10_000);
    expect(t.tick([agent('a', { busy: true, visual: 'editing' })], 40_000)).toEqual([]);
  });

  it('forget starts an agent over (its next snapshot is a baseline again)', () => {
    const t = new ReactionTracker();
    t.observe(agent('a', { lastTest: test(false, 0) }), 100_000);
    t.forget('a');
    expect(t.observe(agent('a', { lastTest: test(false, 0) }), 200_000)).toEqual([]);
  });
});
