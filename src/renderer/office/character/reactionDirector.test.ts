import { describe, expect, it } from 'vitest';
import type { ReviewItem } from '@shared/review';
import type { VisualState } from '@shared/agent';
import {
  LONG_TURN_S,
  REACTION_COOLDOWN_S,
  WAITING_LONG_S,
  type ReactionAgentView,
  type ReactionKind,
} from '@shared/animationReactions';
import { ReactionDirector, type ReactionActor } from './reactionDirector';

class FakeActor implements ReactionActor {
  isShown = true;
  displayedVisual: VisualState = 'idle';
  calls: { kind: ReactionKind; side?: string; duringTask?: boolean }[] = [];
  accept = true;
  react(kind: ReactionKind, opts: { side?: 'left' | 'right'; duringTask?: boolean } = {}): boolean {
    if (!this.accept) return false;
    this.calls.push({ kind, side: opts.side, duringTask: opts.duringTask });
    return true;
  }
  get kinds(): ReactionKind[] {
    return this.calls.map((c) => c.kind);
  }
}

function view(id: string, patch: Partial<ReactionAgentView> = {}): ReactionAgentView {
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

function rig(options: { rng?: () => number } = {}) {
  const actors = new Map<string, FakeActor>();
  const agents = new Map<string, ReactionAgentView>();
  const state = { now: 1_000_000, reducedMotion: false, focus: false, woke: 0 };
  let reviewListener: ((list: readonly ReviewItem[]) => void) | null = null;
  const director = new ReactionDirector({
    actor: (id) => actors.get(id) ?? null,
    agent: (id) => agents.get(id) ?? null,
    agents: () => [...agents.values()],
    reducedMotion: () => state.reducedMotion,
    focus: () => state.focus,
    nowMs: () => state.now,
    wake: () => void state.woke++,
    rng: options.rng ?? (() => 0),
    reviews: (listener) => {
      reviewListener = listener;
      return () => (reviewListener = null);
    },
  });
  const add = (id: string, patch: Partial<ReactionAgentView> = {}) => {
    actors.set(id, new FakeActor());
    const v = view(id, patch);
    agents.set(id, v);
    director.observe(v); // the baseline
    return actors.get(id)!;
  };
  const event = (id: string, patch: Partial<ReactionAgentView>) => {
    const v = { ...agents.get(id)!, ...patch };
    agents.set(id, v);
    director.observe(v);
  };
  const advance = (seconds: number) => {
    // frames of 100 ms, like a calm office, with the director updating each one
    for (let t = 0; t < seconds; t += 0.1) {
      state.now += 100;
      director.update();
    }
  };
  return {
    director,
    actors,
    state,
    add,
    event,
    advance,
    reviews: (list: readonly ReviewItem[]) => reviewListener?.(list),
    isListening: () => reviewListener !== null,
  };
}

const review = (id: string, agentId: string, mergedSha: string | null): ReviewItem => ({
  id,
  agentId,
  turnId: 't',
  title: 'x',
  files: [],
  status: 'accepted',
  createdAt: 0,
  resolvedAt: null,
  commitSha: null,
  mergedSha,
  note: null,
});

const test = (passed: boolean, ts: number, id: string) => ({ passed, ts, toolUseId: id });

describe('ReactionDirector: events to reactions', () => {
  it('a failing test makes the character facepalm shortly after, once', () => {
    const r = rig();
    const a = r.add('a');
    r.event('a', { busy: true, visual: 'running', lastTest: test(false, r.state.now, 't1') });
    expect(a.calls).toEqual([]); // not before its short delay
    r.advance(1);
    expect(a.kinds).toEqual(['facepalm']);
    r.advance(10);
    expect(a.kinds).toEqual(['facepalm']);
    expect(r.state.woke).toBeGreaterThan(0);
  });

  it('a passing test is a fist pump, a failing one can also be a head shake', () => {
    const r = rig({ rng: () => 0.99 });
    const a = r.add('a');
    r.event('a', { lastTest: test(true, r.state.now, 't1') });
    r.advance(1);
    expect(a.kinds).toEqual(['fistPump']);
    const b = r.add('b');
    r.event('b', { lastTest: test(false, r.state.now, 't2') });
    r.advance(1);
    expect(b.kinds).toEqual(['headShake']);
  });

  it('a result that was already there when the app started is not news', () => {
    const r = rig();
    const a = r.add('a', { lastTest: test(false, r.state.now - 5 * 60_000, 'old') });
    r.advance(2);
    expect(a.calls).toEqual([]);
  });

  it('cooldown: a second failure inside the cooldown does nothing, one after it plays again', () => {
    const r = rig();
    const a = r.add('a');
    r.event('a', { lastTest: test(false, r.state.now, 't1') });
    r.advance(1);
    r.event('a', { lastTest: test(false, r.state.now, 't2') });
    r.advance(2);
    expect(a.kinds).toEqual(['facepalm']);
    r.advance(REACTION_COOLDOWN_S.facepalm);
    r.event('a', { lastTest: test(false, r.state.now, 't3') });
    r.advance(1);
    expect(a.kinds).toEqual(['facepalm', 'facepalm']);
  });

  it('never during needs-you: the pass is dropped, and so is a facepalm that was waiting when the request came in', () => {
    const r = rig();
    const a = r.add('a', { visual: 'needs_approval', pendingApprovals: [{}] });
    r.event('a', { lastTest: test(true, r.state.now, 't1') });
    r.advance(1);
    expect(a.calls).toEqual([]);
    const b = r.add('b');
    r.event('b', { lastTest: test(false, r.state.now, 't2') });
    r.event('b', { visual: 'needs_approval', pendingApprovals: [{}] }); // an approval arrives inside the 0.4 s delay
    r.advance(1);
    expect(b.calls).toEqual([]);
  });

  it('also respects what the character shows, which can lag the agent: a character still showing needs-you is left alone', () => {
    const r = rig();
    const a = r.add('a');
    a.displayedVisual = 'needs_approval';
    r.event('a', { lastTest: test(true, r.state.now, 't1') });
    r.advance(1);
    expect(a.calls).toEqual([]);
  });

  it('the owner has not answered for 20 s: a foot tap or a watch check, once, and it keeps the needs-you pose to itself', () => {
    const r = rig();
    const a = r.add('a');
    r.event('a', { visual: 'needs_approval', pendingApprovals: [{}] });
    r.advance(WAITING_LONG_S - 3);
    expect(a.calls).toEqual([]);
    r.advance(5);
    expect(a.kinds).toEqual(['footTap']);
    r.advance(60);
    expect(a.kinds).toEqual(['footTap']);
  });

  it('a wait that was answered in time earns nothing', () => {
    const r = rig();
    const a = r.add('a');
    r.event('a', { visual: 'needs_approval', pendingApprovals: [{}] });
    r.advance(10);
    r.event('a', { visual: 'editing', pendingApprovals: [], busy: true });
    r.advance(30);
    expect(a.calls).toEqual([]);
  });

  it('a turn that ends after more than 10 minutes: a phew, then a stretch and a yawn', () => {
    const r = rig({ rng: () => 0.99 });
    const a = r.add('a');
    r.event('a', { busy: true, visual: 'editing' });
    r.advance(1);
    r.state.now += (LONG_TURN_S + 5) * 1000;
    r.event('a', { busy: false, visual: 'done' });
    r.advance(12);
    expect(a.kinds).toEqual(['phew', 'stretchYawn']);
  });

  it('a short turn earns no phew', () => {
    const r = rig();
    const a = r.add('a');
    r.event('a', { busy: true, visual: 'editing' });
    r.advance(30);
    r.event('a', { busy: false, visual: 'done' });
    r.advance(15);
    expect(a.calls).toEqual([]);
  });

  it('a turn that ended in an error earns no phew', () => {
    const r = rig();
    const a = r.add('a');
    r.event('a', { busy: true, visual: 'editing' });
    r.state.now += (LONG_TURN_S + 5) * 1000;
    r.event('a', { busy: false, visual: 'error' });
    r.advance(15);
    expect(a.calls).toEqual([]);
  });
});

describe('ReactionDirector: gating', () => {
  it('Focus mode plays only the quiet ones', () => {
    const r = rig({ rng: () => 0.99 });
    r.state.focus = true;
    const a = r.add('a');
    r.event('a', { lastTest: test(true, r.state.now, 't1') });
    r.advance(1);
    expect(a.calls).toEqual([]); // a fist pump is not quiet
    const b = r.add('b');
    r.event('b', { lastTest: test(false, r.state.now, 't2') });
    r.advance(1);
    expect(b.kinds).toEqual(['headShake']); // the quiet half of the failing pair
  });

  it('reduced motion turns every reaction off, including the ones that were queued', () => {
    const r = rig();
    const a = r.add('a');
    r.event('a', { lastTest: test(true, r.state.now, 't1') });
    r.state.reducedMotion = true;
    r.advance(2);
    expect(a.calls).toEqual([]);
    r.state.reducedMotion = false;
    r.event('a', { lastTest: test(false, r.state.now, 't2') });
    r.state.reducedMotion = true;
    r.advance(2);
    expect(a.calls).toEqual([]);
  });

  it('a character that is not on stage yet gets nothing', () => {
    const r = rig();
    const a = r.add('a');
    a.isShown = false;
    r.event('a', { lastTest: test(true, r.state.now, 't1') });
    r.advance(2);
    expect(a.calls).toEqual([]);
  });

  it('an agent with no character at all is ignored', () => {
    const r = rig();
    r.director.observe(view('ghost'));
    r.director.observe(view('ghost', { lastTest: test(true, r.state.now, 't1') }));
    r.advance(2);
    expect(r.director.pending).toBe(0);
  });

  it('a busy office never does more than four at once; the rest wait their turn or lapse', () => {
    const r = rig({ rng: () => 0.99 });
    const ids = Array.from({ length: 12 }, (_, i) => `a${i}`);
    for (const id of ids) r.add(id);
    for (const id of ids) r.event(id, { lastTest: test(true, r.state.now, `t-${id}`) });
    r.advance(1);
    const playing = ids.filter((id) => r.actors.get(id)!.calls.length > 0).length;
    expect(playing).toBe(4);
  });

  it('forget drops what was queued for an agent', () => {
    const r = rig();
    const a = r.add('a');
    r.event('a', { lastTest: test(true, r.state.now, 't1') });
    expect(r.director.pending).toBe(1);
    r.director.forget('a');
    expect(r.director.pending).toBe(0);
    r.advance(2);
    expect(a.calls).toEqual([]);
  });
});

describe('ReactionDirector: reviews and hand-offs', () => {
  it('a review that was waiting and is now merged is a fist pump for its agent', () => {
    const r = rig({ rng: () => 0.99 });
    const a = r.add('a');
    r.reviews([review('r1', 'a', null)]);
    r.advance(1);
    expect(a.calls).toEqual([]);
    r.reviews([review('r1', 'a', 'abc123')]);
    r.advance(1);
    expect(a.kinds).toEqual(['fistPump']);
  });

  it('a review that was already merged when the list first arrived is history', () => {
    const r = rig({ rng: () => 0.99 });
    const a = r.add('a');
    r.reviews([review('old', 'a', 'abc123')]);
    r.advance(1);
    r.reviews([review('old', 'a', 'abc123'), review('r2', 'a', null)]);
    r.advance(1);
    expect(a.calls).toEqual([]);
  });

  it('a landed folder: the carrier high-fives with its right hand and the receiver with its left, both mid-task allowed', () => {
    const r = rig();
    const a = r.add('a');
    const b = r.add('b');
    expect(r.director.canHighFive('a', 'b')).toBe(true);
    expect(r.director.highFive('a', 'b')).toBe(true);
    expect(a.calls).toEqual([{ kind: 'highFive', side: 'right', duringTask: true }]);
    expect(b.calls).toEqual([{ kind: 'highFive', side: 'left', duringTask: true }]);
  });

  it('the high-five obeys the rules: not while either needs the owner, not with reduced motion, not twice in a row, not off stage', () => {
    const r = rig();
    r.add('a');
    r.add('b', { visual: 'needs_approval', pendingApprovals: [{}] });
    expect(r.director.canHighFive('a', 'b')).toBe(false);
    const r2 = rig();
    r2.add('a');
    r2.add('b');
    r2.state.reducedMotion = true;
    expect(r2.director.highFive('a', 'b')).toBe(false);
    r2.state.reducedMotion = false;
    expect(r2.director.highFive('a', 'b')).toBe(true);
    expect(r2.director.canHighFive('a', 'b')).toBe(false); // cooldown
    const r3 = rig();
    r3.add('a');
    r3.add('b').isShown = false;
    expect(r3.director.canHighFive('a', 'b')).toBe(false);
    expect(r3.director.canHighFive('a', 'a')).toBe(false);
  });

  it('Focus mode keeps the high-five out', () => {
    const r = rig();
    r.add('a');
    r.add('b');
    r.state.focus = true;
    expect(r.director.canHighFive('a', 'b')).toBe(false);
  });

  it('unsubscribes from the review list on dispose', () => {
    const r = rig();
    expect(r.isListening()).toBe(true);
    r.director.dispose();
    expect(r.isListening()).toBe(false);
  });
});

describe('ReactionDirector: the dev hook', () => {
  it('fire asks like an event (rules apply), react plays directly (the live captures)', () => {
    const r = rig();
    const a = r.add('a');
    expect(r.director.react('a', 'phew')).toBe(true);
    expect(a.kinds).toEqual(['phew']);
    expect(r.director.fire('a', { kind: 'testFail' })).toBe(1);
    r.state.focus = true;
    expect(r.director.fire('a', { kind: 'testPass' })).toBe(0);
    expect(r.director.react('nobody', 'phew')).toBe(false);
  });
});
